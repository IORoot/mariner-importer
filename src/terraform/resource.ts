/** One instance of a `resource` or `data` block. */
import { evaluateJson, type Scope } from "./evaluate.ts";
import type { JsonObject } from "./files.ts";
import type { Module } from "./module.ts";
import {
  Block,
  type Data,
  isList,
  isMap,
  LazyObject,
  type Reference,
  Repeated,
  textOf,
  unknown,
  unique,
  type Value,
} from "./value.ts";

/** What makes one instance of a repeated block different from the next. */
export interface Instance {
  /** Its `count` index or `for_each` key; absent when the block isn't repeated, or it isn't known how. */
  readonly key?: string | number;
  /** Stands for an unknown number of them. */
  readonly many: boolean;
}

export interface ResourceOptions extends Instance {
  readonly module: Module;
  readonly mode: "resource" | "data";
  readonly type: string;
  readonly name: string;
  readonly body: JsonObject;
  readonly scope: Scope;
  /** What to call it when it isn't written as a block of its own. */
  readonly address?: string;
  readonly block?: string;
  readonly isModule?: boolean;
}

/** Where in a resource something is referred to. */
export interface Mention {
  /** The attributes and blocks leading to it, without numbers: `ip_configuration.subnet_id`. */
  readonly at: string;
  readonly reference: Reference;
}

/** Says how Terraform behaves, not what a resource is joined to. */
const META = new Set([
  "count",
  "for_each",
  "provider",
  "depends_on",
  "lifecycle",
  "provisioner",
  "connection",
  "timeouts",
]);

export const keyText = (key: string | number | undefined): string =>
  key === undefined ? "" : typeof key === "number" ? `[${key}]` : `["${key}"]`;

export class Resource extends LazyObject {
  readonly module: Module;
  readonly mode: "resource" | "data";
  readonly type: string;
  readonly name: string;
  readonly body: JsonObject;
  readonly instance: Instance;
  /** As Terraform writes it. */
  readonly address: string;
  /** The same without any keys, so alike for every instance of the block. */
  readonly block: string;
  /** Stands for a module that isn't on disk. */
  readonly isModule: boolean;
  readonly #scope: Scope;
  readonly #values = new Map<string, Value>();
  #mentions: readonly Mention[] | undefined;

  constructor(options: ResourceOptions) {
    super((name) => this.#read(name));
    const { module, mode, type, name, key, many, body, scope } = options;
    this.module = module;
    this.mode = mode;
    this.type = type;
    this.name = name;
    this.body = body;
    this.instance = { ...(key !== undefined && { key }), many };
    this.isModule = options.isModule ?? false;
    this.#scope = scope;
    const own = `${mode === "data" ? "data." : ""}${type}.${name}`;
    this.address = options.address ?? `${module.prefix}${own}${keyText(key)}`;
    this.block = options.block ?? `${module.blockPrefix}${own}`;
  }

  /** An attribute or block as written, if it is. */
  attribute(name: string): Value | undefined {
    const dynamic = this.body.dynamic as JsonObject | undefined;
    if (!Object.hasOwn(this.body, name) && !(dynamic && Object.hasOwn(dynamic, name))) return undefined;
    let value = this.#values.get(name);
    if (!value) {
      // Something that refers to itself in the end stays unknown.
      this.#values.set(name, unknown());
      if (Object.hasOwn(this.body, name)) value = evaluateJson(this.body[name]!, this.#scope);
      if (dynamic && Object.hasOwn(dynamic, name)) {
        const made = evaluateJson({ dynamic: { [name]: dynamic[name]! } }, this.#scope).data;
        const blocks = isMap(made) ? made.get(name)! : unknown();
        const written = value?.data;
        value = isList(written) && isList(blocks.data) ? { data: [...written, ...blocks.data], from: [] } : blocks;
      }
      this.#values.set(name, value!);
    }
    return value;
  }

  #read(name: string): Value {
    const reference = { resource: this, path: name };
    if (this.type === "terraform_remote_state" && name === "outputs") {
      const outputs = this.module.root.workspace.remoteOutputs(this);
      if (outputs) return outputs;
    }
    // What is given to a module that isn't on disk isn't what it gives back, but for its name.
    const value = this.isModule && name !== "name" ? undefined : this.attribute(name);
    if (!value) return unknown([reference]);
    return { ...value, data: this.#blocks(name, value), from: unique([reference, ...value.from]) } as Value;
  }

  /** Blocks remember where they are, so that `subnet.*.id` can be followed back to one of them. */
  #blocks(name: string, { data }: Value): Data | undefined {
    if (!isList(data)) return data;
    return data.map((item, at) => {
      if (!isMap(item.data)) return item;
      const path = `${name}.${textOf(item.data.get("name")) ?? at}`;
      return { ...item, data: new Block(item.data, { resource: this, path }) };
    });
  }

  /** Everything it refers to, and where. */
  get mentions(): readonly Mention[] {
    if (this.#mentions) return this.#mentions;
    const found: Mention[] = [];
    const walk = (at: string, value: Value) => {
      for (const reference of value.from) found.push({ at, reference });
      const { data } = value;
      if (isList(data)) for (const item of data) walk(at, item);
      else if (isMap(data)) for (const [key, item] of data) walk(`${at}.${key}`, item);
      else if (data instanceof Repeated) walk(at, data.one);
      // A whole resource, passed as it is.
      else if (data instanceof Resource) found.push({ at, reference: { resource: data, path: "id" } });
    };
    const dynamic = Object.keys((this.body.dynamic as JsonObject | undefined) ?? {});
    for (const name of new Set([...Object.keys(this.body), ...dynamic])) {
      if (name === "dynamic" || META.has(name)) continue;
      walk(name, this.attribute(name)!);
    }
    this.#mentions = found;
    return found;
  }
}
