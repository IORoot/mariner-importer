/** Reads folders of Terraform into JSON. Nothing is run and nothing is fetched. */
import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { basename, join, relative, resolve } from "node:path";
import { parse } from "@cdktn/hcl2json";
import { ImportError } from "../infrastructure.ts";

export type Json = string | number | boolean | null | readonly Json[] | JsonObject;
export interface JsonObject {
  readonly [key: string]: Json;
}

/** Every `.tf` file of one folder, taken together as Terraform does. */
export interface Folder {
  readonly path: string;
  readonly resources: Blocks;
  readonly data: Blocks;
  /** Each module call by name. */
  readonly modules: ReadonlyMap<string, JsonObject>;
  readonly variables: ReadonlyMap<string, JsonObject>;
  readonly outputs: ReadonlyMap<string, JsonObject>;
  readonly locals: ReadonlyMap<string, Json>;
  readonly moved: readonly JsonObject[];
  /** The `backend` block's type and settings. */
  readonly backend?: { readonly type: string; readonly settings: JsonObject };
  /** Has something only a folder that is run would have. */
  readonly isRun: boolean;
}

/** Blocks by type, then name. */
export type Blocks = ReadonlyMap<string, ReadonlyMap<string, JsonObject>>;

const isObject = (json: Json | undefined): json is JsonObject =>
  typeof json === "object" && json !== null && !Array.isArray(json);
const objects = (json: Json | undefined): JsonObject[] =>
  json === undefined ? [] : ([json].flat() as Json[]).filter(isObject);

export const parseFile = async (path: string): Promise<JsonObject> => {
  const text = await readFile(path, "utf8");
  if (!text.trim()) return {};
  try {
    // The parser takes only names it knows the ending of.
    return ((await parse(basename(path), text)) ?? {}) as JsonObject;
  } catch (error) {
    const why = error instanceof Error ? error.message : String(error);
    throw new ImportError(`${path} isn't valid Terraform, so nothing was imported.\n${why.trim()}`);
  }
};

const readFolder = async (path: string): Promise<Folder> => {
  const names = (await readdir(path)).sort();
  const files = await Promise.all(
    names.filter((name) => name.endsWith(".tf")).map((name) => parseFile(join(path, name))),
  );

  const named = (kind: string) => {
    const found = new Map<string, JsonObject>();
    for (const file of files)
      for (const group of objects(file[kind]))
        for (const [name, blocks] of Object.entries(group)) for (const block of objects(blocks)) found.set(name, block);
    return found;
  };
  const typed = (kind: string): Blocks => {
    const found = new Map<string, Map<string, JsonObject>>();
    for (const file of files)
      for (const types of objects(file[kind]))
        for (const [type, group] of Object.entries(types)) {
          const byName = found.get(type) ?? new Map<string, JsonObject>();
          found.set(type, byName);
          for (const one of objects(group))
            for (const [name, blocks] of Object.entries(one))
              for (const block of objects(blocks)) byName.set(name, block);
        }
    return found;
  };

  const terraform = files.flatMap((file) => objects(file.terraform));
  const backends = terraform.flatMap((block) => objects(block.backend)).flatMap((block) => Object.entries(block));
  const [type, settings] = backends[0] ?? [];
  return {
    path,
    resources: typed("resource"),
    data: typed("data"),
    modules: named("module"),
    variables: named("variable"),
    outputs: named("output"),
    locals: new Map(files.flatMap((file) => objects(file.locals).flatMap((block) => Object.entries(block)))),
    moved: files.flatMap((file) => objects(file.moved)),
    ...(type && { backend: { type, settings: objects(settings)[0] ?? {} } }),
    isRun:
      files.some((file) => file.provider !== undefined) ||
      terraform.some((block) => block.backend !== undefined || block.cloud !== undefined) ||
      names.some((name) => name.endsWith(".tfvars")),
  };
};

/** Folders that have been read, by their full path. */
export class Folders {
  readonly #read = new Map<string, Promise<Folder>>();
  readonly #ready = new Map<string, Folder>();

  async read(path: string): Promise<Folder> {
    const full = resolve(path);
    let reading = this.#read.get(full);
    if (!reading) {
      reading = readFolder(full);
      this.#read.set(full, reading);
    }
    const folder = await reading;
    this.#ready.set(full, folder);
    return folder;
  }

  /** One that has been read already. */
  get(path: string): Folder | undefined {
    return this.#ready.get(resolve(path));
  }

  /** Reads the local modules a folder calls, those they call, and so on. */
  async follow(path: string, seen = new Set<string>()): Promise<void> {
    const full = resolve(path);
    if (seen.has(full)) return;
    seen.add(full);
    const folder = await this.read(full);
    await Promise.all(localModules(folder).map((called) => this.follow(called, seen)));
  }
}

export const localSource = (folder: Folder, source: Json | undefined): string | undefined => {
  if (typeof source !== "string" || !/^\.\.?(\/|$)/.test(source)) return undefined;
  const path = resolve(folder.path, source.replace("//", "/"));
  return existsSync(path) ? path : undefined;
};

const localModules = (folder: Folder): string[] =>
  [...folder.modules.values()].flatMap((call) => localSource(folder, call.source) ?? []);

/** Where `terraform init` put each remote module, by its name: `network.subnets`. */
export const downloadedModules = async (root: string): Promise<ReadonlyMap<string, string>> => {
  const manifest = join(root, ".terraform", "modules", "modules.json");
  if (!existsSync(manifest)) return new Map();
  try {
    const { Modules } = JSON.parse(await readFile(manifest, "utf8")) as { Modules: { Key: string; Dir: string }[] };
    const found = Modules.map(({ Key, Dir }) => [Key, resolve(root, Dir)] as const);
    return new Map(found.filter(([key, dir]) => key && existsSync(dir)));
  } catch {
    return new Map();
  }
};

const SKIPPED = /^(\..*|node_modules|examples?|tests?|fixtures)$/i;

const terraformFolders = async (path: string): Promise<string[]> => {
  const entries = await readdir(path, { withFileTypes: true });
  const below = await Promise.all(
    entries
      .filter((entry) => entry.isDirectory() && !SKIPPED.test(entry.name))
      .map((entry) => terraformFolders(join(path, entry.name))),
  );
  return [...(entries.some((entry) => entry.isFile() && entry.name.endsWith(".tf")) ? [path] : []), ...below.flat()];
};

/** The folders that are run by themselves, rather than used by others, in order of path. */
export const findRoots = async (path: string, folders: Folders): Promise<string[]> => {
  const found = await terraformFolders(resolve(path));
  const read = await Promise.all(found.map((one) => folders.read(one)));
  const called = new Set(read.flatMap(localModules));
  const free = read.filter((folder) => !called.has(folder.path));
  const run = free.filter((folder) => folder.isRun);
  const here = resolve(path);
  return (run.length ? run : free)
    .map((folder) => folder.path)
    .sort((a, b) => relative(here, a).localeCompare(relative(here, b), "en", { numeric: true }));
};
