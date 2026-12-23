/** One instance of a module, or a root: what its variables, locals and outputs come to, and the resources it makes. */
import { evaluateJson, type Scope, within } from "./evaluate.ts";
import { type Blocks, type Folder, type Json, type JsonObject, localSource } from "./files.ts";
import { parseTemplate, type Expression } from "./expression.ts";
import { type Instance, keyText, Resource } from "./resource.ts";
import type { Root } from "./workspace.ts";
import { isKnown, isList, isMap, known, LazyObject, Repeated, textOf, unknown, type Value } from "./value.ts";

interface ModuleOptions {
  readonly root: Root;
  readonly folder: Folder;
  /** `module.network["a"].`, or nothing for a root. */
  readonly prefix: string;
  readonly blockPrefix: string;
  /** The names of the modules it is in, as `.terraform/modules` writes them. */
  readonly names: readonly string[];
  readonly input: (name: string) => Value | undefined;
  /** Which of the root's providers one of this module's is. */
  readonly provider: (name: string) => string;
}

/** Something repeated: each instance, and what its name stands for in an expression. */
interface Expanded<T> {
  readonly all: readonly T[];
  readonly value: Value;
}

const DEEPEST = 20;

/** Fills in what `optional(type, default)` says of a value. */
const withDefaults = (value: Value, type: Expression | undefined): Value => {
  if (type?.kind !== "call") return value;
  const [of] = type.args;
  const { data } = value;
  if (type.name === "optional") return withDefaults(value, of);
  if (type.name === "object" && of?.kind === "object" && isMap(data)) {
    const filled = new Map(data);
    for (const [key, inner] of of.entries) {
      const name = key.kind === "literal" ? String(key.value) : undefined;
      if (name === undefined) continue;
      const fallback = inner.kind === "call" && inner.name === "optional" ? inner.args[1] : undefined;
      const now = filled.get(name);
      if (now && now.data !== null) filled.set(name, withDefaults(now, inner));
      else if (fallback) filled.set(name, withDefaults(plain(fallback), inner));
    }
    return { ...value, data: filled };
  }
  if (type.name === "list" || type.name === "set") {
    return isList(data) ? { ...value, data: data.map((one) => withDefaults(one, of)) } : value;
  }
  if (type.name === "map" && isMap(data)) {
    return { ...value, data: new Map([...data].map(([key, one]) => [key, withDefaults(one, of)])) };
  }
  return value;
};

/** A default is always written out in full. */
const plain = (expression: Expression): Value => {
  if (expression.kind === "literal") return known(expression.value);
  if (expression.kind === "tuple") return known(expression.items.map(plain));
  if (expression.kind !== "object") return unknown();
  return known(new Map(expression.entries.map(([key, value]) => [textOf(plain(key)) ?? "", plain(value)])));
};

export class Module {
  readonly root: Root;
  readonly folder: Folder;
  readonly prefix: string;
  readonly blockPrefix: string;
  readonly names: readonly string[];
  readonly provider: (name: string) => string;
  readonly #input: ModuleOptions["input"];
  readonly #memo = new Map<string, unknown>();
  readonly scope: Scope;

  constructor(options: ModuleOptions) {
    this.root = options.root;
    this.folder = options.folder;
    this.prefix = options.prefix;
    this.blockPrefix = options.blockPrefix;
    this.names = options.names;
    this.provider = options.provider;
    this.#input = options.input;
    const roots = new Map<string, Value>([
      ["var", known(new LazyObject((name) => this.variable(name)))],
      ["local", known(new LazyObject((name) => this.local(name)))],
      ["module", known(new LazyObject((name) => this.module(name).value))],
      ["data", known(new LazyObject((type) => this.#blocks("data", type)))],
      ["terraform", known(new Map([["workspace", known("default")]]))],
      ["path", unknown()],
      ["self", unknown()],
      ["each", unknown()],
      ["count", unknown()],
    ]);
    this.scope = {
      lookup: (name) => roots.get(name) ?? this.#blocks("resource", name),
      complain: (message) => this.root.workspace.warn(`${this.root.name}: ${this.prefix}${message}`),
    };
  }

  /** Works something out once. If it needs itself, it gets `meanwhile`. */
  #once<T>(key: string, meanwhile: T, work: () => T): T {
    if (this.#memo.has(key)) return this.#memo.get(key) as T;
    this.#memo.set(key, meanwhile);
    const made = work();
    this.#memo.set(key, made);
    return made;
  }

  variable(name: string): Value {
    return this.#once(`var.${name}`, unknown(), () => {
      const block = this.folder.variables.get(name);
      const given = this.#input(name);
      const set = given && !(given.data === null && block?.nullable === false) ? given : undefined;
      const value = set ?? (block?.default === undefined ? unknown() : evaluateJson(block.default, this.scope));
      if (block?.sensitive === true) return unknown(value.from);
      if (typeof block?.type !== "string" || !block.type.includes("optional")) return value;
      try {
        return withDefaults(value, parseTemplate(block.type));
      } catch {
        return value;
      }
    });
  }

  local(name: string): Value {
    const json = this.folder.locals.get(name);
    return json === undefined
      ? unknown()
      : this.#once(`local.${name}`, unknown(), () => evaluateJson(json, this.scope));
  }

  output(name: string): Value {
    const block = this.folder.outputs.get(name);
    return block?.value === undefined
      ? unknown()
      : this.#once(`output.${name}`, unknown(), () => evaluateJson(block.value!, this.scope));
  }

  get outputs(): Value {
    return known(new LazyObject((name) => this.output(name)));
  }

  #blocks(mode: "resource" | "data", type: string): Value {
    return known(new LazyObject((name) => this.#resource(mode, type, name)?.value ?? unknown()));
  }

  #resource(mode: "resource" | "data", type: string, name: string): Expanded<Resource> | undefined {
    const blocks: Blocks = mode === "data" ? this.folder.data : this.folder.resources;
    const body = blocks.get(type)?.get(name);
    if (!body) return undefined;
    return this.#once(`${mode}.${type}.${name}`, { all: [], value: unknown() }, () =>
      this.#expand(
        body,
        (instance, scope) => new Resource({ module: this, mode, type, name, body, scope, ...instance }),
      ),
    );
  }

  /** A module call: its instances' resources and outputs. */
  module(name: string): Expanded<Module | Resource> {
    const call = this.folder.modules.get(name);
    if (!call) return { all: [], value: unknown() };
    const meanwhile: Expanded<Module | Resource> = { all: [], value: unknown() };
    return this.#once(`module.${name}`, meanwhile, () => {
      const names = [...this.names, name];
      const path = localSource(this.folder, call.source) ?? this.root.downloaded.get(names.join("."));
      const folder = path === undefined ? undefined : this.root.workspace.folders.get(path);
      return this.#expand<Module | Resource>(call, (instance, scope) =>
        folder && names.length < DEEPEST
          ? this.#follow(name, names, folder, call, instance, scope)
          : this.#unread(name, call, instance, scope),
      );
    });
  }

  #follow(
    name: string,
    names: readonly string[],
    folder: Folder,
    call: JsonObject,
    { key }: Instance,
    scope: Scope,
  ): Module {
    const providers = (call.providers ?? {}) as Readonly<Record<string, Json>>;
    return new Module({
      root: this.root,
      folder,
      names,
      prefix: `${this.prefix}module.${name}${keyText(key)}.`,
      blockPrefix: `${this.blockPrefix}module.${name}.`,
      input: (variable) =>
        Object.hasOwn(call, variable) && !["source", "version", "providers", "count", "for_each"].includes(variable)
          ? evaluateJson(call[variable]!, scope)
          : undefined,
      provider: (wanted) => {
        const given = providers[wanted];
        return this.provider(typeof given === "string" ? given.replace(/^\$\{\s*|\s*\}$/g, "") : wanted);
      },
    });
  }

  /** A module that isn't on disk is taken as one resource, of whatever type its source is known to make. */
  #unread(name: string, call: JsonObject, instance: Instance, scope: Scope): Resource {
    const source = typeof call.source === "string" ? call.source : "";
    const type = this.root.workspace.moduleType(source);
    const { source: _source, version: _version, providers: _providers, ...body } = call;
    if (!type) this.root.workspace.missing(source || name);
    return new Resource({
      module: this,
      mode: "resource",
      type: type ?? "module",
      name,
      body,
      scope,
      ...instance,
      address: `${this.prefix}module.${name}${keyText(instance.key)}`,
      block: `${this.blockPrefix}module.${name}`,
      isModule: true,
    });
  }

  #expand<T extends Module | Resource>(body: JsonObject, make: (instance: Instance, scope: Scope) => T): Expanded<T> {
    const valueOf = (made: T): Value => (made instanceof Module ? made.outputs : known(made));
    const single = (many: boolean, names: ReadonlyMap<string, Value>): Expanded<T> => {
      const one = make({ many }, within(this.scope, names));
      return { all: [one], value: known(new Repeated(valueOf(one))) };
    };

    if (body.count !== undefined && body.count !== null) {
      const count = evaluateJson(body.count, this.scope);
      const number = Number(textOf(count) ?? Number.NaN);
      if (Number.isNaN(number))
        return single(!count.optional, new Map([["count", known(new Map([["index", known(0)]]))]]));
      const all = Array.from({ length: Math.min(number, 1000) }, (_, key) =>
        make({ key, many: false }, within(this.scope, new Map([["count", known(new Map([["index", known(key)]]))]]))),
      );
      return { all, value: known(all.map(valueOf)) };
    }

    if (body.for_each !== undefined && body.for_each !== null) {
      const over = evaluateJson(body.for_each, this.scope);
      const { data } = over;
      const each = (key: Value, value: Value) =>
        new Map([
          [
            "each",
            known(
              new Map([
                ["key", key],
                ["value", value],
              ]),
            ),
          ],
        ]);
      if (!isMap(data) && !isList(data)) {
        if (data === null) return { all: [], value: known(new Map()) };
        const one = data instanceof Repeated ? data.one : unknown(over.from);
        return single(true, each(isKnown(one) && textOf(one) !== undefined ? one : unknown(), one));
      }
      const pairs: (readonly [string, Value, Value])[] = isMap(data)
        ? [...data].map(([key, value]) => [key, known(key), value])
        : data.map((value, at) => [textOf(value) ?? String(at), value, value]);
      const made = pairs.map(([key, eachKey, value]) => {
        return [key, make({ key, many: false }, within(this.scope, each(eachKey, value)))] as const;
      });
      return { all: made.map(([, one]) => one), value: known(new Map(made.map(([key, one]) => [key, valueOf(one)]))) };
    }

    const one = make({ many: false }, this.scope);
    return { all: [one], value: valueOf(one) };
  }

  /** Everything it makes, and everything the modules it calls make. */
  resources(): Resource[] {
    const own = (["resource", "data"] as const).flatMap((mode) =>
      [...(mode === "data" ? this.folder.data : this.folder.resources)].flatMap(([type, blocks]) =>
        [...blocks.keys()].flatMap((name) => this.#resource(mode, type, name)?.all ?? []),
      ),
    );
    const below = [...this.folder.modules.keys()].flatMap((name) =>
      this.module(name).all.flatMap((made) => (made instanceof Module ? made.resources() : [made])),
    );
    return [...own, ...below];
  }

  /** `moved` blocks here and below, as full addresses. */
  moved(): [string, string][] {
    const address = (json: Json | undefined) =>
      typeof json === "string" ? `${this.prefix}${json.replace(/^\$\{\s*|\s*\}$/g, "")}` : undefined;
    const own = this.folder.moved.flatMap((block): [string, string][] => {
      const [from, to] = [address(block.from), address(block.to)];
      return from && to ? [[from, to]] : [];
    });
    const below = [...this.folder.modules.keys()].flatMap((name) =>
      this.module(name).all.flatMap((made) => (made instanceof Module ? made.moved() : [])),
    );
    return [...own, ...below];
  }
}
