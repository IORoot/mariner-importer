/** Reads a Compose project as `docker compose up` would: its files merged, its variables filled in. */
import { existsSync } from "node:fs";
import { readdir, readFile, stat } from "node:fs/promises";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import {
  asList,
  asMap,
  asText,
  asTexts,
  isYamlMap,
  readYaml,
  TAG,
  type Yaml,
  type YamlMap,
} from "../containers/yaml.ts";
import { ImportError } from "../infrastructure.ts";

const NAMES = ["compose.yaml", "compose.yml", "docker-compose.yml", "docker-compose.yaml"];
const SKIPPED = /^(\..*|node_modules|vendor)$/i;

export interface Project {
  /** Its folder, from the one being imported. */
  readonly name: string;
  readonly services: ReadonlyMap<string, YamlMap>;
  /** Those behind a profile that wasn't asked for. */
  readonly inactive: readonly string[];
  readonly networks: YamlMap;
  readonly volumes: YamlMap;
}

type Variables = ReadonlyMap<string, string>;

/** Fills in `$NAME`, `${NAME:-default}` and the like. */
const fill = (text: string, variables: Variables): string => {
  let at = 0;
  /** Reads up to the brace that closes the expression it is in, or to the end. */
  const read = (isInside: boolean): string => {
    let made = "";
    while (at < text.length) {
      const rest = text.slice(at);
      if (isInside && rest.startsWith("}")) break;
      const simple = /^\$([A-Za-z_]\w*)/.exec(rest);
      const braced = /^\$\{([A-Za-z_]\w*)(:?[-?+])?/.exec(rest);
      if (rest.startsWith("$$")) {
        made += "$";
        at += 2;
      } else if (simple) {
        made += variables.get(simple[1]!) ?? "";
        at += simple[0].length;
      } else if (braced) {
        at += braced[0].length;
        const inner = read(true);
        at++;
        const value = variables.get(braced[1]!);
        const operator = braced[2] ?? "";
        const isSet = value !== undefined && !(operator.startsWith(":") && value === "");
        if (operator.endsWith("+")) made += isSet ? inner : "";
        else made += isSet ? value : operator.endsWith("-") ? inner : "";
      } else {
        made += rest[0];
        at++;
      }
    }
    return made;
  };
  return read(false);
};

const filled = (value: Yaml, variables: Variables): Yaml => {
  if (typeof value === "string") return value.includes("$") ? fill(value, variables) : value;
  if (Array.isArray(value)) return value.map((one) => filled(one, variables));
  if (isYamlMap(value)) return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, filled(v, variables)]));
  return value;
};

/** The variables in an `.env` file; none if it isn't there. */
const readVariables = async (path: string): Promise<Map<string, string>> => {
  const variables = new Map<string, string>();
  if (!existsSync(path)) return variables;
  for (const line of (await readFile(path, "utf8")).split(/\r?\n/)) {
    const [, name, said] = /^\s*(?:export\s+)?([A-Za-z_][\w.-]*)\s*[=:]\s*(.*?)\s*$/.exec(line) ?? [];
    if (!name) continue;
    const quoted = /^(["'])(.*?)\1/.exec(said!);
    const value = quoted ? quoted[2]! : said!.replace(/(^|\s+)#.*$/, "");
    variables.set(name, quoted?.[1] === "'" ? value : fill(value, variables));
  }
  return variables;
};

/** `["A=1"]` or `{A: 1}`, as the second. */
const pairs = (value: Yaml): YamlMap =>
  Array.isArray(value)
    ? Object.fromEntries(
        asTexts(value).map((one) => {
          const at = one.indexOf("=");
          return at < 0 ? [one, null] : [one.slice(0, at), one.slice(at + 1)];
        }),
      )
    : asMap(value);
const names = (value: Yaml): YamlMap =>
  Array.isArray(value) ? Object.fromEntries(asTexts(value).map((one) => [one, null])) : asMap(value);

/** `./data:/var/lib/data:ro` in its long form. */
const volume = (value: Yaml): Yaml => {
  const text = asText(value);
  if (text === undefined) return value;
  const [source, target] = text.split(/:(?![\\/]{0,1}$)(?=[\\/~.$\w])/);
  if (target === undefined) return { type: "volume", target: source };
  return {
    type: /^[./~\\]|^[a-z]:/i.test(source!) ? "bind" : "volume",
    source,
    target: target.replace(/(?<=.)\/$/, ""),
  };
};

/** Each setting that may be written in several ways, in one. */
const NORMAL: Readonly<Record<string, (value: Yaml, folder: string) => Yaml>> = {
  environment: pairs,
  labels: pairs,
  depends_on: names,
  networks: names,
  volumes: (value) => asList(value).map(volume),
  env_file: (value, folder) =>
    (Array.isArray(value) ? value : [value]).flatMap((one) => {
      const path = asText(one) ?? asText(asMap(one).path);
      return path === undefined ? [] : [resolve(folder, path)];
    }),
};

const normal = (service: Yaml, folder: string): YamlMap =>
  Object.fromEntries(
    Object.entries(asMap(service)).map(([name, value]) => {
      const change = NORMAL[name];
      if (!change || value === null || value === undefined) return [name, value];
      const tag = asMap(value)[TAG];
      return [name, tag ? { [TAG]: tag, value: change(asMap(value).value, folder) } : change(value, folder)];
    }),
  );

const REPLACED = /^(command|entrypoint|test)$/;

/** Puts one file's settings over another's, as Compose does. */
const merge = (under: Yaml, over: Yaml, name = ""): Yaml => {
  if (isYamlMap(over) && TAG in over) return over[TAG] === "!override" ? over.value : undefined;
  if (over === undefined) return under;
  if (isYamlMap(over)) {
    const base = isYamlMap(under) ? under : {};
    const merged: YamlMap = { ...base };
    for (const [key, value] of Object.entries(over)) {
      const made = merge(base[key], value, key);
      if (made === undefined) delete merged[key];
      else merged[key] = made;
    }
    return merged;
  }
  if (over === null) return under ?? null;
  if (!Array.isArray(over) || !Array.isArray(under) || REPLACED.test(name)) return over;
  // A volume is known by where it is put.
  const target = (one: Yaml) => (name === "volumes" ? asText(asMap(one).target) : undefined) ?? JSON.stringify(one);
  const kept = new Map([...under, ...over].map((one) => [target(one), one]));
  return [...kept.values()];
};

interface Model {
  readonly services: YamlMap;
  readonly networks: YamlMap;
  readonly volumes: YamlMap;
}

class Reader {
  readonly #here: string;
  readonly #opened = new Set<string>();

  constructor(here: string) {
    this.#here = here;
  }

  async #file(path: string, variables: Variables): Promise<YamlMap> {
    const shown = relative(this.#here, path) || path;
    if (!existsSync(path)) throw new ImportError(`${shown} isn't there.`);
    const [first] = readYaml(await readFile(path, "utf8"), shown);
    return asMap(filled(first, variables));
  }

  async model(paths: readonly string[], variables: Variables): Promise<Model> {
    let model: Model = { services: {}, networks: {}, volumes: {} };
    for (const path of paths) {
      if (this.#opened.has(path)) throw new ImportError(`${relative(this.#here, path)} includes itself.`);
      this.#opened.add(path);
      const folder = dirname(path);
      const file = await this.#file(path, variables);
      for (const one of asList(file.include)) {
        const said = asText(one) ?? asMap(one).path;
        const included = (Array.isArray(said) ? asTexts(said) : [asText(said)]).flatMap((name) =>
          name === undefined ? [] : [resolve(folder, name)],
        );
        if (!included.length) continue;
        const own = await readVariables(join(dirname(included[0]!), ".env"));
        model = merge(
          (await this.model(included, new Map([...own, ...variables]))) as unknown as Yaml,
          model as unknown as Yaml,
        ) as unknown as Model;
      }
      const services: YamlMap = {};
      for (const name of Object.keys(asMap(file.services)))
        services[name] = await this.#service(path, file, name, variables, new Set());
      model = {
        services: asMap(merge(model.services, services)),
        networks: asMap(merge(model.networks, asMap(file.networks))),
        volumes: asMap(merge(model.volumes, asMap(file.volumes))),
      };
      this.#opened.delete(path);
    }
    return model;
  }

  /** A service with what it extends under it. */
  async #service(path: string, file: YamlMap, name: string, variables: Variables, seen: Set<string>): Promise<YamlMap> {
    const service = normal(asMap(file.services)[name], dirname(path));
    const { extends: extended } = service;
    if (!extended) return service;
    const at = `${path}#${name}`;
    if (seen.has(at)) throw new ImportError(`${relative(this.#here, path)}: the service ${name} extends itself.`);
    seen.add(at);
    const other = asText(extended) ?? asText(asMap(extended).service);
    const from = asText(asMap(extended).file);
    const otherPath = from === undefined ? path : resolve(dirname(path), from);
    const otherFile = from === undefined ? file : await this.#file(otherPath, variables);
    if (other === undefined || !(other in asMap(otherFile.services)))
      throw new ImportError(`${relative(this.#here, path)}: the service ${name} extends one that isn't there.`);
    const { extends: _, ...own } = service;
    return asMap(merge(await this.#service(otherPath, otherFile, other, variables, seen), own));
  }
}

/** The files Compose would use in a folder. */
const standardFiles = (folder: string): string[] => {
  const main = NAMES.find((name) => existsSync(join(folder, name)));
  if (!main) return [];
  const stem = main.replace(/\.ya?ml$/, "");
  const override = [`${stem}.override.yml`, `${stem}.override.yaml`].find((name) => existsSync(join(folder, name)));
  return [main, ...(override ? [override] : [])];
};

const readProject = async (
  here: string,
  folder: string,
  files: readonly string[] | undefined,
  profiles: readonly string[] | undefined,
): Promise<Project> => {
  const variables = await readVariables(join(folder, ".env"));
  const listed = variables.get("COMPOSE_FILE")?.split(variables.get("COMPOSE_PATH_SEPARATOR") ?? ":");
  const paths = (files ?? listed ?? standardFiles(folder)).map((file) =>
    isAbsolute(file) ? file : join(folder, file),
  );
  const model = await new Reader(here).model(paths, variables);
  const wanted = new Set([...(profiles ?? []), ...(variables.get("COMPOSE_PROFILES")?.split(",") ?? [])]);

  const services = new Map<string, YamlMap>();
  const inactive: string[] = [];
  for (const [name, said] of Object.entries(model.services)) {
    const service = asMap(said);
    const own = asTexts(service.profiles);
    if (own.length && !wanted.has("*") && !own.some((profile) => wanted.has(profile))) {
      inactive.push(name);
      continue;
    }
    let environment: YamlMap = {};
    for (const file of asTexts(service.env_file))
      environment = { ...environment, ...Object.fromEntries(await readVariables(file)) };
    services.set(name, { ...service, environment: { ...environment, ...asMap(service.environment) } });
  }
  const name = relative(here, folder).replaceAll("\\", "/") || ".";
  return { name, services, inactive, networks: model.networks, volumes: model.volumes };
};

const findFolders = async (folder: string): Promise<string[]> => {
  const entries = await readdir(folder, { withFileTypes: true });
  const below = await Promise.all(
    entries
      .filter((entry) => entry.isDirectory() && !SKIPPED.test(entry.name))
      .map((entry) => findFolders(join(folder, entry.name))),
  );
  return [...(standardFiles(folder).length ? [folder] : []), ...below.flat()];
};

export interface ProjectOptions {
  readonly roots?: readonly string[];
  readonly files?: readonly string[];
  readonly profiles?: readonly string[];
}

export const readProjects = async (path: string, options: ProjectOptions): Promise<Project[]> => {
  const here = resolve(path);
  if (!existsSync(here)) throw new ImportError(`${path} isn't there.`);
  if ((await stat(here)).isFile()) {
    if (options.files || options.roots)
      throw new ImportError(`${path} is a file. Give its folder to use --file or --root.`);
    return readProjects(dirname(here), { ...options, files: [here] });
  }
  if (options.files && options.roots) throw new ImportError("Use --file or --root, not both.");
  const folders = options.files
    ? [here]
    : options.roots
      ? options.roots.map((root) => resolve(here, root))
      : (await findFolders(here)).sort((a, b) => a.localeCompare(b, "en", { numeric: true }));
  if (!folders.length) throw new ImportError(`There is no Compose file in ${path}. Use --file if it has another name.`);
  for (const folder of folders)
    if (!options.files && (!existsSync(folder) || !standardFiles(folder).length))
      throw new ImportError(`There is no Compose file in ${folder}.`);
  return Promise.all(folders.map((folder) => readProject(here, folder, options.files, options.profiles)));
};
