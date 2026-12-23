/** One root's resources, and how they refer to each other. */
import { hostsIn, hostsInFile, telemetryLink } from "../containers/hosts.ts";
import { asList, asMap, asMaps, asText, asTexts, isYamlMap, type Yaml, type YamlMap } from "../containers/yaml.ts";

export interface Resource {
  readonly kind: string;
  /** The part of `apiVersion` before the `/`; nothing for the core ones. */
  readonly group: string;
  readonly name: string;
  readonly namespace: string;
  readonly body: YamlMap;
}

export interface Backend {
  /** The Service and port, as `web :80`. */
  readonly label: string;
  readonly workloads: readonly Resource[];
}

const WORKLOADS = /^(Deployment|StatefulSet|DaemonSet|CronJob|ReplicaSet|ReplicationController|Pod)$/;
const CLUSTER_WIDE =
  /^(Cluster.*|CustomResourceDefinition|PersistentVolume|StorageClass|.*Class|.*WebhookConfiguration|APIService|Node|ValidatingAdmissionPolicy.*|MutatingAdmissionPolicy.*)$/;

export const isWorkload = ({ kind, group }: Resource): boolean =>
  WORKLOADS.test(kind) && ["", "apps", "batch"].includes(group);
export const isClusterWide = ({ kind }: Resource): boolean => CLUSTER_WIDE.test(kind);

const specOf = (resource: Resource): YamlMap => asMap(resource.body.spec);

const podOf = (resource: Resource): YamlMap => {
  if (resource.kind === "Pod") return resource.body;
  const spec = resource.kind === "CronJob" ? asMap(asMap(specOf(resource).jobTemplate).spec) : specOf(resource);
  return asMap(spec.template);
};
const podSpec = (resource: Resource): YamlMap => asMap(podOf(resource).spec);
const containersOf = (resource: Resource): YamlMap[] => {
  const { containers, initContainers } = podSpec(resource);
  return [...asMaps(containers), ...asMaps(initContainers)];
};

/** The image of the container that a workload is for: the one it is named after, or else the first. */
export const imageOf = (resource: Resource): string | undefined => {
  const containers = asMaps(podSpec(resource).containers);
  const main = containers.find((one) => `-${resource.name}-`.includes(`-${asText(one.name)}-`)) ?? containers[0];
  return asText(main?.image);
};

/** The volumes a workload mounts from claims, by name. */
export const claimsOf = (resource: Resource): string[] => [
  ...asMaps(podSpec(resource).volumes).flatMap((one) => asText(asMap(one.persistentVolumeClaim).claimName) ?? []),
  ...asMaps(specOf(resource).volumeClaimTemplates).flatMap((one) => asText(asMap(one.metadata).name) ?? []),
];

/** The ConfigMaps or Secrets a workload uses. */
export const settingsOf = (resource: Resource, kind: "ConfigMap" | "Secret"): string[] => {
  const [ref, key, volume, named] =
    kind === "ConfigMap"
      ? (["configMapRef", "configMapKeyRef", "configMap", "name"] as const)
      : (["secretRef", "secretKeyRef", "secret", "secretName"] as const);
  const volumes = asMaps(podSpec(resource).volumes);
  const projected = volumes.flatMap((one) => asMaps(asMap(one.projected).sources));
  const found = [
    ...containersOf(resource).flatMap((container) => [
      ...asMaps(container.envFrom).map((one) => asMap(one[ref]).name),
      ...asMaps(container.env).map((one) => asMap(asMap(one.valueFrom)[key]).name),
    ]),
    ...volumes.map((one) => asMap(one[volume])[named]),
    ...projected.map((one) => asMap(one[volume]).name),
  ];
  return [...new Set(found.flatMap((one) => asText(one) ?? []))];
};

export class Cluster {
  readonly resources: readonly Resource[];
  readonly hooks: number;
  readonly #byName = new Map<string, Resource>();
  readonly #behind = new Map<Resource, readonly Resource[]>();

  constructor(bodies: readonly YamlMap[], defaultNamespace: string) {
    const all = bodies.map((body): Resource => {
      const metadata = asMap(body.metadata);
      const [group, version] = asText(body.apiVersion)!.split("/") as [string, string?];
      return {
        kind: asText(body.kind)!,
        group: version === undefined ? "" : group,
        name: asText(metadata.name) ?? asText(metadata.generateName) ?? "unnamed",
        namespace: asText(metadata.namespace) ?? defaultNamespace,
        body,
      };
    });
    // Hooks and chart tests run once, around a release.
    const isHook = ({ body }: Resource) => "helm.sh/hook" in asMap(asMap(body.metadata).annotations);
    this.resources = all.filter((one) => !isHook(one));
    this.hooks = all.length - this.resources.length;
    for (const one of this.resources) {
      const at = `${one.kind}|${one.namespace}|${one.name}`;
      if (!this.#byName.has(at)) this.#byName.set(at, one);
    }
  }

  find(kind: string, name: string | undefined, namespace: string): Resource | undefined {
    return name === undefined ? undefined : this.#byName.get(`${kind}|${namespace}|${name}`);
  }

  /** The workloads a Service sends to. */
  behind(service: Resource): readonly Resource[] {
    let found = this.#behind.get(service);
    if (!found) {
      const selector = Object.entries(asMap(specOf(service).selector));
      found = selector.length
        ? this.resources.filter((one) => {
            if (!isWorkload(one) || one.namespace !== service.namespace) return false;
            const labels = asMap(asMap(podOf(one).metadata).labels);
            return selector.every(([name, value]) => asText(labels[name]) === asText(value));
          })
        : [];
      this.#behind.set(service, found);
    }
    return found;
  }

  /** The Service that a host is, as seen from a namespace: `web`, `web.shop`, `web-0.web.shop.svc.cluster.local`. */
  serviceAt(host: string, namespace: string): Resource | undefined {
    const parts = host.replace(/\.svc(\..*)?$/, "").split(".");
    const [a, b, c] = parts;
    if (parts.length === 1) return this.find("Service", a, namespace);
    if (parts.length === 2) return this.find("Service", a, b!) ?? this.find("Service", b, namespace);
    return parts.length === 3 ? this.find("Service", b, c!) : undefined;
  }

  /** Every host named in a workload's settings, with what to call the Link if it is only of a minor kind. */
  hostsOf(workload: Resource): Map<string, string | undefined> {
    const found = new Map<string, string | undefined>();
    const add = (hosts: Iterable<string>, setting = "") => {
      const minor = telemetryLink(setting);
      for (const host of hosts) if (!minor || !found.has(host)) found.set(host, minor);
    };
    for (const container of containersOf(workload)) {
      const known = new Map<string, string>();
      const filled = (text: string) => text.replace(/\$\(([\w.-]+)\)/g, (all, name: string) => known.get(name) ?? all);
      for (const one of asMaps(container.env)) {
        const setting = asText(one.name) ?? "";
        const from = asMap(asMap(one.valueFrom).configMapKeyRef);
        const config = this.find("ConfigMap", asText(from.name), workload.namespace);
        const value = config ? asMap(config.body.data)[asText(from.key) ?? ""] : one.value;
        const text = filled(asText(value) ?? "");
        known.set(setting, text);
        add(hostsIn(text, setting), setting);
      }
      for (const one of asMaps(container.envFrom)) {
        const config = this.find("ConfigMap", asText(asMap(one.configMapRef).name), workload.namespace);
        for (const [setting, value] of Object.entries(asMap(config?.body.data)))
          add(hostsIn(asText(value) ?? "", setting), setting);
      }
      for (const said of [...asTexts(container.command), ...asTexts(container.args)]) {
        const word = filled(said);
        const [, option, value] = /^--?([\w.-]+)=(.*)$/s.exec(word) ?? [];
        add(option ? hostsIn(value!, option) : word.includes("\n") ? hostsInFile(word) : hostsIn(word));
      }
    }
    const volumes = asMaps(podSpec(workload).volumes);
    const mounted = [...volumes, ...volumes.flatMap((one) => asMaps(asMap(one.projected).sources))];
    for (const one of mounted) {
      const config = this.find("ConfigMap", asText(asMap(one.configMap).name), workload.namespace);
      for (const text of Object.values(asMap(config?.body.data))) add(hostsInFile(asText(text) ?? ""));
    }
    return found;
  }

  /** What a route sends to: a Service, by name, and a port, by number or name. */
  backend(name: Yaml, namespace: string, port?: Yaml): Backend | undefined {
    const said = asText(name);
    const service =
      said === undefined ? undefined : (this.find("Service", said, namespace) ?? this.serviceAt(said, namespace));
    if (!service) return undefined;
    const ports = asMaps(specOf(service).ports);
    const wanted = asText(port);
    const named = ports.find((one) => asText(one.name) === wanted);
    const number = (named && asText(named.port)) ?? wanted ?? (ports.length === 1 ? asText(ports[0]!.port) : undefined);
    return { label: `${service.name}${number ? ` :${number}` : ""}`, workloads: this.behind(service) };
  }

  /** How many a workload runs: a number, or `N` if an autoscaler decides. */
  replicas(workload: Resource): string | undefined {
    const isScaled = this.resources.some((one) => {
      if (one.kind !== "HorizontalPodAutoscaler" || one.namespace !== workload.namespace) return false;
      const target = asMap(specOf(one).scaleTargetRef);
      return asText(target.name) === workload.name && asText(target.kind) === workload.kind;
    });
    if (isScaled) return "N";
    const number = Number(asText(specOf(workload).replicas) ?? 1);
    return number > 1 ? String(number) : undefined;
  }
}

/** A way in, and what it leads to. */
export interface Route {
  readonly hosts: readonly string[];
  readonly backends: readonly Backend[];
  /** The gateways it is reached through: names, each with its namespace. */
  readonly gateways: readonly { readonly name: string; readonly namespace: string }[];
  /** Only for calls between workloads, so not a way in. */
  readonly isInside?: boolean;
}

const some = (backends: readonly (Backend | undefined)[]): Backend[] => backends.flatMap((one) => one ?? []);

const ingress = (cluster: Cluster, resource: Resource): Route => {
  const spec = specOf(resource);
  const rules = asMaps(spec.rules);
  const backends = [
    spec.defaultBackend,
    spec.backend,
    ...rules.flatMap((rule) => asMaps(asMap(rule.http).paths).map((path) => path.backend)),
  ];
  return {
    hosts: rules.flatMap((rule) => asText(rule.host) ?? []),
    gateways: [],
    backends: some(
      backends.filter(isYamlMap).map((backend) => {
        const service = asMap(backend.service);
        const port = asMap(service.port);
        return cluster.backend(
          service.name ?? backend.serviceName,
          resource.namespace,
          port.number ?? port.name ?? backend.servicePort,
        );
      }),
    ),
  };
};

const gatewayRoute = (cluster: Cluster, resource: Resource): Route => {
  const spec = specOf(resource);
  const parents = asMaps(spec.parentRefs);
  return {
    hosts: asTexts(spec.hostnames),
    gateways: parents
      .filter((one) => (asText(one.kind) ?? "Gateway") === "Gateway")
      .flatMap((one) => {
        const name = asText(one.name);
        return name ? [{ name, namespace: asText(one.namespace) ?? resource.namespace }] : [];
      }),
    isInside: parents.length > 0 && parents.every((one) => one.kind === "Service"),
    backends: some(
      asMaps(spec.rules)
        .flatMap((rule) => asMaps(rule.backendRefs))
        .map((one) => cluster.backend(one.name, asText(one.namespace) ?? resource.namespace, one.port)),
    ),
  };
};

const traefik = (cluster: Cluster, resource: Resource): Route => {
  const routes = asMaps(specOf(resource).routes);
  const matches = routes.flatMap((route) => asText(route.match) ?? []);
  return {
    hosts: matches
      .flatMap((match) => [...match.matchAll(/Host(?:SNI)?\(([^)]*)\)/g)])
      .flatMap(([, said]) => [...said!.matchAll(/[`"']([^`"'*]+)[`"']/g)].map((host) => host[1]!)),
    gateways: [],
    backends: some(
      routes
        .flatMap((route) => asMaps(route.services))
        .map((one) => cluster.backend(one.name, asText(one.namespace) ?? resource.namespace, one.port)),
    ),
  };
};

const istio = (cluster: Cluster, resource: Resource): Route => {
  const spec = specOf(resource);
  const gateways = asTexts(spec.gateways).filter((name) => name !== "mesh");
  return {
    hosts: asTexts(spec.hosts).filter((host) => host !== "*"),
    isInside: !gateways.length,
    gateways: gateways.map((said) => {
      const [namespace, name] = said.includes("/") ? said.split("/") : [resource.namespace, said];
      return { name: name!, namespace: namespace! };
    }),
    backends: some(
      [...asList(spec.http), ...asList(spec.tcp), ...asList(spec.tls)]
        .flatMap((one) => asMaps(asMap(one).route))
        .map((one) => {
          const to = asMap(one.destination);
          return cluster.backend(to.host, resource.namespace, asMap(to.port).number);
        }),
    ),
  };
};

/** By kind and API group: how each way of routing is read. */
export const routeOf = (cluster: Cluster, resource: Resource): Route | undefined => {
  const { kind, group } = resource;
  if (kind === "Ingress" && /^(networking\.k8s\.io|extensions)$/.test(group)) return ingress(cluster, resource);
  if (/^(HTTP|GRPC|TCP|TLS|UDP)Route$/.test(kind) && group === "gateway.networking.k8s.io")
    return gatewayRoute(cluster, resource);
  if (/^IngressRoute(TCP|UDP)?$/.test(kind) && /^traefik\./.test(group)) return traefik(cluster, resource);
  if (kind === "VirtualService" && group === "networking.istio.io") return istio(cluster, resource);
  return undefined;
};

export const isGateway = ({ kind, group }: Resource): boolean =>
  kind === "Gateway" && /^(gateway\.networking\.k8s\.io|networking\.istio\.io)$/.test(group);

/** The hosts a Gateway answers to. */
export const gatewayHosts = (resource: Resource): string[] => {
  const { listeners, servers } = specOf(resource);
  const said = [
    ...asMaps(listeners).flatMap((one) => asText(one.hostname) ?? []),
    ...asMaps(servers).flatMap((one) => asTexts(one.hosts)),
  ];
  return said.filter((host) => host !== "*");
};

export const isLoadBalancer = (resource: Resource): boolean =>
  resource.kind === "Service" && resource.group === "" && specOf(resource).type === "LoadBalancer";

export const scaledBy = (resource: Resource): { readonly kind: string; readonly name: string } | undefined => {
  const target = asMap(specOf(resource).scaleTargetRef);
  const [kind, name] = [asText(target.kind), asText(target.name)];
  return kind && name ? { kind, name } : undefined;
};
