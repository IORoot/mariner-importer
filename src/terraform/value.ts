/**
 * Values that may be unknown, and that remember which resources they came from.
 * `azurerm_subnet.app.id` is unknown until Terraform runs, but that it is that subnet's is what a diagram needs.
 */
import type { Resource } from "./resource.ts";

/** One attribute of one resource. */
export interface Reference {
  readonly resource: Resource;
  /** The names and keys followed from the resource, joined with dots. */
  readonly path: string;
}

/** Something whose attributes are worked out only when asked for: a resource, or a module's outputs. */
export interface Lazy {
  get(name: string): Value;
}

/** Stands for every instance of something repeated an unknown number of times. */
export class Repeated {
  readonly one: Value;
  constructor(one: Value) {
    this.one = one;
  }
}

export class LazyObject implements Lazy {
  readonly get: (name: string) => Value;
  constructor(get: (name: string) => Value) {
    this.get = get;
  }
}

export type Data =
  string | number | boolean | null | readonly Value[] | ReadonlyMap<string, Value> | LazyObject | Repeated;

export interface Value {
  /** Absent when unknown. */
  readonly data?: Data;
  /** What it came from, the nearest first; not what its items came from. */
  readonly from: readonly Reference[];
  /** An unknown number that is nought or one, as in `var.enabled ? 1 : 0`. */
  readonly optional?: boolean;
}

export const known = (data: Data, from: readonly Reference[] = []): Value => ({ data, from });
export const unknown = (from: readonly Reference[] = []): Value => ({ from });
export const NULL = known(null);

export const isKnown = (value: Value): value is Value & { readonly data: Data } => value.data !== undefined;
export const isMap = (data: Data | undefined): data is ReadonlyMap<string, Value> => data instanceof Map;
export const isList = (data: Data | undefined): data is readonly Value[] => Array.isArray(data);

/** One block inside a resource. What isn't written in it, such as its id, Terraform fills in later. */
export class Block extends Map<string, Value> {
  readonly reference: Reference;
  constructor(entries: ReadonlyMap<string, Value>, reference: Reference) {
    super(entries);
    this.reference = reference;
  }
}

/** The same value, said to have come from more places. */
export const withFrom = (value: Value, from: readonly Reference[]): Value =>
  from.length ? { ...value, from: unique([...value.from, ...from]) } : value;

export const unique = (references: readonly Reference[]): readonly Reference[] => {
  if (references.length < 2) return references;
  const seen = new Map<Resource, Set<string>>();
  return references.filter(({ resource, path }) => {
    const paths = seen.get(resource) ?? new Set();
    seen.set(resource, paths);
    if (paths.has(path)) return false;
    paths.add(path);
    return true;
  });
};

/** Everything a value and its items came from. */
export const allFrom = (value: Value): readonly Reference[] => {
  const { data } = value;
  const items = isList(data) ? data : isMap(data) ? [...data.values()] : data instanceof Repeated ? [data.one] : [];
  return items.length ? unique([...value.from, ...items.flatMap(allFrom)]) : value.from;
};

export const textOf = (value: Value | undefined): string | undefined =>
  typeof value?.data === "string" || typeof value?.data === "number" ? String(value.data) : undefined;
