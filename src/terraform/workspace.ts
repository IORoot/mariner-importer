/** Every root being imported together, so that each can look things up in the others. */
import { existsSync } from "node:fs";
import { readdir, stat } from "node:fs/promises";
import { join, relative, resolve } from "node:path";
import { ImportError } from "../infrastructure.ts";
import { evaluateJson, type Scope } from "./evaluate.ts";
import { parseExpression } from "./expression.ts";
import { downloadedModules, findRoots, type Folder, Folders, type JsonObject, parseFile } from "./files.ts";
import { evaluate } from "./evaluate.ts";
import { Module } from "./module.ts";
import type { Resource } from "./resource.ts";
import { isMap, known, textOf, unknown, type Value } from "./value.ts";

export interface TerraformOptions {
  /** Import only these roots, given as paths from the folder being imported. */
  readonly roots?: readonly string[];
  readonly varFiles?: readonly string[];
  readonly vars?: Readonly<Record<string, string>>;
  /** Draw the plumbing too. */
  readonly all?: boolean;
  /** Draw permission, security group and private DNS Links too. As `all` unless given. */
  readonly allLinks?: boolean;
}

export class Root {
  readonly workspace: Workspace;
  /** Its path from the folder being imported; "." for that folder itself. */
  readonly name: string;
  readonly folder: Folder;
  readonly downloaded: ReadonlyMap<string, string>;
  readonly module: Module;
  #resources: readonly Resource[] | undefined;

  constructor(
    workspace: Workspace,
    name: string,
    folder: Folder,
    downloaded: ReadonlyMap<string, string>,
    variables: ReadonlyMap<string, Value>,
  ) {
    this.workspace = workspace;
    this.name = name;
    this.folder = folder;
    this.downloaded = downloaded;
    this.module = new Module({
      root: this,
      folder,
      prefix: "",
      blockPrefix: "",
      names: [],
      input: (variable) => variables.get(variable),
      provider: (provider) => provider,
    });
  }

  get resources(): readonly Resource[] {
    this.#resources ??= this.module.resources();
    return this.#resources;
  }
}

/** Not an empty diagram: an update would take out everything the author has. */
const nothingIn = (path: string) =>
  new ImportError(`${path} has no resources or modules, so there is nothing to draw.`);

const NOWHERE: Scope = { lookup: () => unknown(), complain: () => {} };

export class Workspace {
  readonly folders = new Folders();
  readonly roots: Root[] = [];
  readonly warnings = new Set<string>();
  /** Remote modules that aren't on disk. */
  readonly #missing = new Set<string>();
  /** The resource type a registry module is known to make. */
  readonly moduleType: (source: string) => string | undefined;

  private constructor(moduleType: Workspace["moduleType"]) {
    this.moduleType = moduleType;
  }

  static async open(path: string, options: TerraformOptions, moduleType: Workspace["moduleType"]): Promise<Workspace> {
    const workspace = new Workspace(moduleType);
    const { folders } = workspace;
    if (!(await isFolder(path))) throw new ImportError(`There is no folder at ${path}.`);
    const found = options.roots?.length
      ? options.roots.map((root) => resolve(path, root))
      : await findRoots(path, folders);
    for (const root of found) if (!(await isFolder(root))) throw new ImportError(`There is no folder at ${root}.`);
    if (!found.length) throw new ImportError(`There are no .tf files in ${path}.`);

    const shared = new Map<string, Value>();
    for (const file of options.varFiles ?? []) {
      if (!existsSync(file)) throw new ImportError(`There is no variables file at ${file}.`);
      for (const [name, value] of await readVariables(file)) shared.set(name, value);
    }
    for (const root of found) {
      const downloaded = await downloadedModules(root);
      await folders.follow(root);
      for (const module of downloaded.values()) await folders.follow(module);
      const folder = folders.get(root)!;
      if (!folder.resources.size && !folder.data.size && !folder.modules.size) {
        if (options.roots) throw nothingIn(root);
        continue;
      }

      const names = (await readdir(root)).filter((name) => name.endsWith(".auto.tfvars")).sort();
      const variables = new Map<string, Value>();
      for (const name of ["terraform.tfvars", ...names]) {
        if (!existsSync(join(root, name))) continue;
        for (const [key, value] of await readVariables(join(root, name))) variables.set(key, value);
      }
      for (const [key, value] of shared) variables.set(key, value);
      for (const [key, text] of Object.entries(options.vars ?? {}))
        variables.set(key, readVariable(text, folder.variables.get(key)));
      const name = relative(resolve(path), root).replaceAll("\\", "/") || ".";
      workspace.roots.push(new Root(workspace, name, folder, downloaded, variables));
    }
    if (!workspace.roots.length) throw nothingIn(path);
    return workspace;
  }

  warn(message: string): void {
    this.warnings.add(message);
  }

  missing(source: string): void {
    this.#missing.add(source);
  }

  get missingModules(): readonly string[] {
    return [...this.#missing].sort();
  }

  /** What a `terraform_remote_state` gives, if it certainly is another root's state. */
  remoteOutputs(resource: Resource): Value | undefined {
    const type = textOf(resource.attribute("backend"));
    const config = resource.attribute("config")?.data;
    const settings = isMap(config) ? config : undefined;
    const matches = this.roots.filter((root) => {
      if (root === resource.module.root) return false;
      if (type === "local") {
        const path = textOf(settings?.get("path"));
        return path !== undefined && resolve(resource.module.root.folder.path, path) === statePath(root);
      }
      const { backend } = root.folder;
      if (!backend || backend.type !== type || !settings) return false;
      const theirs = Object.entries(backend.settings).map(([key, json]) => [key, textOf(evaluateJson(json, NOWHERE))]);
      const place = theirs.filter(([key]) => PLACES.has(key!));
      return (
        place.some(([key]) => key === "key" || key === "prefix") &&
        place.every(([key, said]) => textOf(settings.get(key!)) === said)
      );
    });
    return matches.length === 1 ? matches[0]!.module.outputs : undefined;
  }
}

const isFolder = async (path: string): Promise<boolean> => existsSync(path) && (await stat(path)).isDirectory();

/** The backend settings that together say which state it is. */
const PLACES = new Set(["key", "prefix", "bucket", "container_name", "storage_account_name"]);

const statePath = (root: Root): string | undefined => {
  const { backend, path } = root.folder;
  if (backend && backend.type !== "local") return undefined;
  const said = backend?.settings.path;
  return resolve(path, typeof said === "string" ? said : "terraform.tfstate");
};

const readVariables = async (file: string): Promise<[string, Value][]> =>
  Object.entries(await parseFile(file)).map(([name, json]) => [name, evaluateJson(json, NOWHERE)]);

/** `--var name=value`: text, unless the variable says it is something else. */
const readVariable = (text: string, block: JsonObject | undefined): Value => {
  if (block?.type === undefined || block.type === "string" || block.type === "${string}") return known(text);
  try {
    return evaluate(parseExpression(text), NOWHERE);
  } catch {
    return known(text);
  }
};
