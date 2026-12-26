/** Finds what can be deployed from a folder, and has Helm and kubectl write it out as plain manifests. */
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { readdir, readFile, stat } from "node:fs/promises";
import { basename, dirname, join, relative, resolve } from "node:path";
import { asMap, asMaps, asText, asTexts, isYamlMap, readYaml, type YamlMap } from "../containers/yaml.ts";
import { ImportError } from "../infrastructure.ts";

export interface RootOptions {
  readonly roots?: readonly string[];
  readonly valueFiles?: readonly string[];
  readonly set?: readonly string[];
  readonly namespace?: string;
}

export interface Root {
  /** Its folder, from the one being imported. */
  readonly name: string;
  readonly resources: readonly YamlMap[];
}

const SKIPPED = /^(\..*|node_modules)$/i;
const KUSTOMIZATION = ["kustomization.yaml", "kustomization.yml", "Kustomization"];
/** The parts of a kustomization that may name other folders or files. */
const USES = ["resources", "bases", "components"];

interface Found {
  readonly kind: "chart" | "overlay" | "manifests";
  readonly path: string;
  readonly files: readonly string[];
}

const kustomizationIn = (folder: string): string | undefined =>
  KUSTOMIZATION.map((name) => join(folder, name)).find((path) => existsSync(path));

/** Runs a program without a shell, a cluster to talk to, or a way to the network. */
const output = (program: string, args: readonly string[], what: string): Promise<string> =>
  new Promise((done, fail) => {
    const nowhere = "http://127.0.0.1:9";
    const env = {
      ...process.env,
      KUBECONFIG: "/dev/null",
      HTTP_PROXY: nowhere,
      HTTPS_PROXY: nowhere,
      http_proxy: nowhere,
      https_proxy: nowhere,
      NO_PROXY: "",
      no_proxy: "",
      GIT_ALLOW_PROTOCOL: "file",
    };
    execFile(program, args, { env, maxBuffer: 256 * 1024 * 1024 }, (error, stdout, stderr) => {
      if (!error) done(stdout);
      else if (error.code === "ENOENT")
        fail(new ImportError(`${what} needs ${program}, which isn't installed or isn't on the PATH.`));
      else fail(new ImportError(`${program} couldn't write out ${what}. ${stderr.trim()}`));
    });
  });

const chart = async (path: string, name: string, options: RootOptions): Promise<string> => {
  const [about] = readYaml(await readFile(join(path, "Chart.yaml"), "utf8"), join(name, "Chart.yaml"));
  const args = [
    "template",
    asText(asMap(about).name) ?? basename(path),
    path,
    ...(options.namespace ? ["--namespace", options.namespace] : []),
    ...(options.valueFiles ?? []).flatMap((file) => ["--values", resolve(file)]),
    ...(options.set ?? []).flatMap((one) => ["--set", one]),
  ];
  return output("helm", args, `the chart ${name}`).catch((error: Error) => {
    if (!/missing in charts\/ directory/.test(error.message)) throw error;
    throw new ImportError(
      `The chart ${name} needs others that aren't downloaded. Fetch them with: helm dependency update "${path}"`,
    );
  });
};

/** What a kustomization uses from this machine. It must use nothing else, as that would be downloaded. */
const usedBy = async (folder: string, name: string): Promise<string[]> => {
  const path = kustomizationIn(folder)!;
  const said = asMap(readYaml(await readFile(path, "utf8"), join(name, basename(path)))[0]);
  const used = USES.flatMap((part) => asTexts(said[part]));
  return used.map((one) => {
    const there = resolve(folder, one);
    if (existsSync(there)) return there;
    const isRemote = /:\/\/|^git@|\?ref=|^[\w.-]+\.[a-z]+\//i.test(one);
    throw new ImportError(
      isRemote
        ? `${join(name, basename(path))} uses ${one}, which would have to be downloaded. Put a copy beside it and name that.`
        : `${join(name, basename(path))} uses ${one}, which isn't there.`,
    );
  });
};

const overlay = async (path: string, name: string): Promise<string> => {
  const seen = new Set<string>();
  const check = async (folder: string): Promise<void> => {
    if (seen.has(folder)) return;
    seen.add(folder);
    for (const used of await usedBy(folder, relative(path, folder) || name))
      if (kustomizationIn(used)) await check(used);
  };
  await check(path);
  return output("kubectl", ["kustomize", path], `the overlay ${name}`);
};

const isManifest = (text: string) =>
  text.trimStart().startsWith("{")
    ? /"kind"\s*:/.test(text) && /"apiVersion"\s*:/.test(text)
    : /^["']?kind["']?:/m.test(text) && /^["']?apiVersion["']?:/m.test(text);

/** Every resource in some manifests, with lists taken apart. */
const resourcesIn = (text: string, path: string): YamlMap[] => {
  const open = (one: YamlMap): YamlMap[] =>
    asText(one.kind)?.endsWith("List") && Array.isArray(one.items) ? asMaps(one.items).flatMap(open) : [one];
  return readYaml(text, path)
    .flatMap((one) => (isYamlMap(one) ? open(one) : []))
    .filter((one) => asText(one.kind) && asText(one.apiVersion));
};

const read = async (here: string, found: Found, all: readonly Found[], options: RootOptions): Promise<Root> => {
  const { kind, path, files } = found;
  // Loose manifests are named after the folder they are all in, which may have a kustomization of its own.
  const isShared = kind === "manifests" && all.some((one) => one !== found && one.path === path);
  const name = isShared ? "Other manifests" : relative(here, path).replaceAll("\\", "/") || ".";
  const shown = name === "." ? basename(path) : name;
  if (kind !== "manifests") {
    const text = await (kind === "chart" ? chart(path, shown, options) : overlay(path, shown));
    return { name, resources: resourcesIn(text, shown) };
  }
  const read = await Promise.all(
    files.map(async (file) => {
      const text = await readFile(file, "utf8");
      return isManifest(text) ? resourcesIn(text, relative(here, file) || basename(file)) : [];
    }),
  );
  return { name, resources: read.flat() };
};

const find = async (here: string): Promise<Found[]> => {
  const charts: string[] = [];
  const kustomized: string[] = [];
  const loose: string[] = [];
  const walk = async (folder: string): Promise<void> => {
    if (existsSync(join(folder, "Chart.yaml"))) {
      const [about] = readYaml(await readFile(join(folder, "Chart.yaml"), "utf8"), join(folder, "Chart.yaml"));
      if (asMap(about).type !== "library") charts.push(folder);
      return;
    }
    const isKustomized = kustomizationIn(folder) !== undefined;
    if (isKustomized) kustomized.push(folder);
    const entries = await readdir(folder, { withFileTypes: true });
    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name, "en", { numeric: true }))) {
      const path = join(folder, entry.name);
      if (entry.isDirectory() && !SKIPPED.test(entry.name)) await walk(path);
      else if (entry.isFile() && !isKustomized && /\.(ya?ml|json)$/i.test(entry.name)) loose.push(path);
    }
  };
  await walk(here);

  // A folder that can't be followed is reported only if it is the one being imported.
  const used = new Set(
    (await Promise.all(kustomized.map((folder) => usedBy(folder, folder).catch((): string[] => [])))).flat(),
  );
  const isUsed = (path: string): boolean => used.has(path) || (path !== here && isUsed(dirname(path)));
  const manifests: string[] = [];
  for (const path of loose) if (!isUsed(path) && isManifest(await readFile(path, "utf8"))) manifests.push(path);
  return [
    ...(manifests.length ? [{ kind: "manifests", path: here, files: manifests } as const] : []),
    ...charts.map((path) => ({ kind: "chart", path, files: [] }) as const),
    ...kustomized.filter((path) => !used.has(path)).map((path) => ({ kind: "overlay", path, files: [] }) as const),
  ].sort((a, b) => a.path.localeCompare(b.path, "en", { numeric: true }));
};

export const readRoots = async (path: string, options: RootOptions): Promise<Root[]> => {
  const here = resolve(path);
  if (!existsSync(here)) throw new ImportError(`${path} isn't there.`);
  let found: Found[];
  if ((await stat(here)).isFile()) found = [{ kind: "manifests", path: here, files: [here] }];
  else if (!options.roots) found = await find(here);
  else {
    found = [];
    for (const root of options.roots) {
      const folder = resolve(here, root);
      if (!existsSync(folder)) throw new ImportError(`${folder} isn't there.`);
      if ((await stat(folder)).isFile()) found.push({ kind: "manifests", path: folder, files: [folder] });
      else if (kustomizationIn(folder)) found.push({ kind: "overlay", path: folder, files: [] });
      else {
        // The folder itself, and not what else is in it.
        const all = await find(folder);
        found.push(...all.filter((one) => one.path === folder));
        if (!all.some((one) => one.path === folder))
          throw new ImportError(`${folder} has no chart, kustomization or manifests of its own.`);
      }
    }
  }
  if (!found.length) throw new ImportError(`There are no Kubernetes manifests, charts or kustomizations in ${path}.`);
  if ((options.valueFiles ?? options.set) && !found.some((one) => one.kind === "chart"))
    throw new ImportError("--values and --set are for Helm charts, and there is none here.");
  return Promise.all(found.map((one) => read(here, one, found, options)));
};
