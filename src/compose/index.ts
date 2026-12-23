/** The Docker Compose import type. */
import { ContainerDrawing, Roots } from "../containers/drawing.ts";
import { hostsIn, telemetryLink } from "../containers/hosts.ts";
import { lookOf } from "../containers/images.ts";
import { asList, asMap, asMaps, asText, asTexts, type Yaml, type YamlMap } from "../containers/yaml.ts";
import type { Infrastructure } from "../infrastructure.ts";
import { type Project, readProjects } from "./project.ts";

export interface ComposeOptions {
  /** Import only these projects, given as folders from the one being imported. */
  readonly roots?: readonly string[];
  /** Use these files, given from the folder, in place of those with standard names. */
  readonly files?: readonly string[];
  /** Include the services behind these profiles. */
  readonly profiles?: readonly string[];
  /** Draw folders mounted from the machine too. */
  readonly all?: boolean;
  readonly allLinks?: boolean;
}

/** The port something is published on, if it can be reached from another machine. */
const published = (port: Yaml): { readonly port?: string } | undefined => {
  const text = asText(port);
  const long = asMap(port);
  const parts = text?.replace(/\/\w+$/, "").match(/^(?:(\[.*\]|[^:]*):)?(?:([^:]*):)?([^:]*)$/);
  // `host:published:target`, `published:target` or `target`.
  const [address, outside] = parts
    ? parts[2] === undefined
      ? [undefined, parts[1]]
      : [parts[1], parts[2]]
    : [asText(long.host_ip), asText(long.published)];
  if (!text && long.target === undefined) return undefined;
  if (address && /^(127\.|localhost$|\[?::1\]?$)/.test(address)) return undefined;
  return outside && /^\d+(-\d+)?$/.test(outside) ? { port: outside } : {};
};

const replicasOf = (service: YamlMap): number =>
  Number(asText(asMap(service.deploy).replicas) ?? asText(service.scale) ?? 1);

/** What a network is really called, which is how projects share one. */
const sharedName = (project: Project, network: string): string | undefined => {
  const settings = asMap(project.networks[network]);
  if (!settings.external && !settings.name) return undefined;
  return asText(settings.name) ?? asText(asMap(settings.external).name) ?? network;
};

const networksOf = (service: YamlMap): string[] => {
  if (asText(service.network_mode)) return [];
  const named = Object.keys(asMap(service.networks));
  return named.length ? named : ["default"];
};

/** Everything a service can be called by the others. */
const namesOf = (name: string, service: YamlMap): string[] => [
  name,
  ...[service.container_name, service.hostname].flatMap((one) => asText(one) ?? []),
  ...Object.values(asMap(service.networks)).flatMap((network) => asTexts(asMap(network).aliases)),
];

export const readCompose = async (path: string, options: ComposeOptions = {}): Promise<Infrastructure> => {
  const projects = await readProjects(path, options);
  const drawing = new ContainerDrawing(options.allLinks ?? options.all ?? false);
  const roots = new Roots(drawing, projects.length);
  /** By the name of a network that projects share: who is on it, by each of their names. */
  const shared = new Map<string, Map<string, string>>();
  const drawn = projects.map((project) => {
    const { key, zone } = roots.start(project.name);
    const host = drawing.node({ key: key("host"), type: "rack", label: "Docker host", idHint: "docker-host", ...zone });
    const nodeOf = (service: string) => key(`service.${service}`);

    const platform = (network: string): string => {
      const { external } = asMap(project.networks[network]);
      return drawing.node({
        key: key(`network.${network}`),
        type: "subnet",
        label: `${network}${external ? " (existing)" : ""}`,
        idHint: `network-${network}`,
        parent: host,
      });
    };
    const homeOf = (name: string, seen: readonly string[] = []): string => {
      const service = project.services.get(name)!;
      const borrowed = /^service:(.+)$/.exec(asText(service.network_mode) ?? "")?.[1];
      if (borrowed && project.services.has(borrowed) && !seen.includes(borrowed))
        return homeOf(borrowed, [...seen, name]);
      const [first] = networksOf(service);
      return first === undefined ? host : platform(first);
    };

    for (const [name, service] of project.services) {
      const replicas = replicasOf(service);
      const parent = homeOf(name);
      drawing.node({
        key: nodeOf(name),
        ...lookOf(asText(service.image)),
        label: `${name}${replicas > 1 ? ` ×${replicas}` : ""}`,
        idHint: name,
        parent,
      });
      for (const network of networksOf(service)) {
        const at = sharedName(project, network);
        if (at === undefined) continue;
        const there = shared.get(at) ?? new Map<string, string>();
        shared.set(at, there);
        for (const one of namesOf(name, service)) if (!there.has(one)) there.set(one, nodeOf(name));
      }
    }
    return { project, key, host, nodeOf, platform };
  });

  for (const { project, key, host, nodeOf, platform } of drawn) {
    const byName = new Map<string, string>();
    for (const [name] of project.services) byName.set(name, nodeOf(name));
    for (const [name, service] of project.services)
      for (const one of namesOf(name, service)) if (!byName.has(one)) byName.set(one, nodeOf(name));

    for (const [name, service] of project.services) {
      const own = nodeOf(name);
      const networks = networksOf(service);
      for (const network of networks.slice(1)) drawing.link(own, platform(network), "joined");
      const borrowed = /^service:(.+)$/.exec(asText(service.network_mode) ?? "")?.[1];
      if (borrowed && project.services.has(borrowed)) drawing.link(own, nodeOf(borrowed), "joined");

      for (const other of Object.keys(asMap(service.depends_on)))
        if (project.services.has(other)) drawing.link(own, nodeOf(other), "starts after");
      const aliases = new Map<string, string>();
      for (const link of asTexts(service.links)) {
        const [other, alias] = link.split(":") as [string, string?];
        if (!project.services.has(other)) continue;
        drawing.link(own, nodeOf(other), "uses");
        if (alias) aliases.set(alias, nodeOf(other));
      }
      const settings = [
        ...Object.entries(asMap(service.environment)),
        ...[service.command, service.entrypoint].flatMap((one) =>
          (asText(one)?.split(/\s+/) ?? asTexts(one)).map((word): [string, Yaml] => {
            const [, option, value] = /^--?([\w.-]+)=(.*)$/.exec(word) ?? [];
            return option ? [option, value] : ["", word];
          }),
        ),
      ];
      for (const [setting, value] of settings) {
        for (const named of hostsIn(asText(value) ?? "", setting)) {
          const other =
            aliases.get(named) ??
            byName.get(named) ??
            networks.map((one) => shared.get(sharedName(project, one) ?? "")?.get(named)).find((one) => one);
          if (other) drawing.link(own, other, "uses", undefined, telemetryLink(setting));
        }
      }

      for (const mounted of asMaps(service.volumes)) {
        const source = asText(mounted.source);
        const type = asText(mounted.type);
        if (!source || type === "tmpfs") continue;
        const isFolder = type === "bind";
        if (isFolder && !options.all) {
          drawing.leaveOut("mounted folders");
          continue;
        }
        const node = drawing.node({
          key: key(`${isFolder ? "folder" : "volume"}.${source}`),
          type: "nas",
          label: source,
          idHint: `${isFolder ? "folder" : "volume"}-${source}`,
          parent: host,
        });
        drawing.link(own, node, "joined");
      }

      for (const port of asList(service.ports)) {
        const at = published(port);
        if (at) drawing.reached(own, at.port && `:${at.port}`);
      }
    }
    if (project.inactive.length) {
      const where = projects.length === 1 ? "" : ` in ${project.name}`;
      drawing.warn(`Behind a profile${where}, so not drawn (--profile adds them): ${project.inactive.join(", ")}.`);
    }
  }
  return drawing.finish("compose");
};
