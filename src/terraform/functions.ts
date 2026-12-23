/** The Terraform functions that decide what exists or what it is called. Any other gives an unknown value. */
import {
  allFrom,
  type Data,
  isKnown,
  isList,
  isMap,
  known,
  LazyObject,
  NULL,
  Repeated,
  textOf,
  unknown,
  type Value,
} from "./value.ts";

/** Thrown when the answer can't be known. */
class Unknown extends Error {}

const data = (value: Value | undefined): Data => {
  if (!value || !isKnown(value)) throw new Unknown();
  return value.data;
};
const text = (value: Value | undefined): string => {
  const found = data(value);
  if (typeof found === "object") throw new Unknown();
  return String(found);
};
const number = (value: Value | undefined): number => {
  const found = Number(text(value));
  if (Number.isNaN(found)) throw new Unknown();
  return found;
};
const list = (value: Value | undefined): readonly Value[] => {
  const found = data(value);
  if (isList(found)) return found;
  if (found instanceof Repeated) return [found.one];
  if (isMap(found)) return [...found.values()];
  throw new Unknown();
};
const map = (value: Value | undefined): ReadonlyMap<string, Value> => {
  const found = data(value);
  if (found === null) return new Map();
  if (!isMap(found)) throw new Unknown();
  return found;
};

/** What tells two simple values apart. */
const mark = (value: Value): string => {
  const found = data(value);
  if (found !== null && typeof found === "object") throw new Unknown();
  return `${typeof found}:${found}`;
};
const distinct = (values: readonly Value[]): Value[] => {
  const seen = new Set<unknown>();
  return values.filter((value) => {
    const at = isKnown(value) && (value.data === null || typeof value.data !== "object") ? mark(value) : value;
    return !seen.has(at) && Boolean(seen.add(at));
  });
};
const flatten = (values: readonly Value[]): Value[] =>
  values.flatMap((value) => (isList(value.data) ? flatten(value.data) : [value]));
const isBlank = (value: Value) => value.data === null || value.data === "";
const strings = (values: readonly string[]) => known(values.map((one) => known(one)));
const trimmed = (from: string, marks: string, start: boolean, end: boolean) => {
  let [a, b] = [0, from.length];
  while (start && a < b && marks.includes(from[a]!)) a++;
  while (end && b > a && marks.includes(from[b - 1]!)) b--;
  return from.slice(a, b);
};

const FUNCTIONS: Readonly<Record<string, (...args: Value[]) => Value>> = {
  abs: (a) => known(Math.abs(number(a))),
  ceil: (a) => known(Math.ceil(number(a))),
  floor: (a) => known(Math.floor(number(a))),
  chomp: (a) => known(text(a).replace(/[\r\n]+$/, "")),
  coalesce: (...args) => {
    for (const arg of args) {
      if (!isKnown(arg)) return unknown(args.flatMap(allFrom));
      if (!isBlank(arg)) return arg;
    }
    return NULL;
  },
  coalescelist: (...args) => args.find((arg) => list(arg).length) ?? known([]),
  compact: (a) => known(list(a).filter((one) => !isBlank(one))),
  concat: (...args) => known(args.flatMap((arg) => list(arg))),
  contains: (a, b) => known(list(a).some((one) => mark(one) === mark(b!))),
  distinct: (a) => known(distinct(list(a))),
  element: (a, b) => {
    const items = list(a);
    return items[number(b) % items.length] ?? unknown();
  },
  endswith: (a, b) => known(text(a).endsWith(text(b))),
  flatten: (a) => known(flatten(list(a))),
  format: (a, ...args) => {
    let at = 0;
    return known(
      text(a).replace(/%(?:%|(0?)(\d*)(?:\.\d+)?([sdvq]))/g, (whole, zero: string, width: string, kind: string) => {
        if (whole === "%%") return "%";
        const said = text(args[at++]).padStart(Number(width || 0), zero || " ");
        return kind === "q" ? `"${said}"` : said;
      }),
    );
  },
  index: (a, b) => known(list(a).findIndex((one) => mark(one) === mark(b!))),
  join: (a, b) => known(list(b).map(text).join(text(a))),
  keys: (a) => strings([...map(a).keys()].sort()),
  length: (a) => {
    const found = data(a);
    if (found instanceof Repeated) throw new Unknown();
    return known(typeof found === "string" ? found.length : list(a).length);
  },
  lookup: (a, b, c) => map(a).get(text(b)) ?? c ?? unknown(),
  lower: (a) => known(text(a).toLowerCase()),
  max: (...args) => known(Math.max(...args.map(number))),
  merge: (...args) => {
    const merged = new Map<string, Value>();
    for (const arg of args) for (const [key, value] of map(arg)) merged.set(key, value);
    return known(merged);
  },
  min: (...args) => known(Math.min(...args.map(number))),
  one: (a) => list(a)[0] ?? NULL,
  range: (...args) => {
    const [from, to, step] =
      args.length > 1 ? [number(args[0]), number(args[1]), number(args[2] ?? known(1))] : [0, number(args[0]), 1];
    const items: Value[] = [];
    for (let at = from; step > 0 ? at < to : at > to; at += step) {
      if (!step || items.length > 1000) throw new Unknown();
      items.push(known(at));
    }
    return known(items);
  },
  replace: (a, b, c) => {
    const [from, find, put] = [text(a), text(b), text(c)];
    if (!/^\/.*\/$/.test(find)) return known(from.replaceAll(find, () => put));
    return known(from.replace(new RegExp(find.slice(1, -1), "g"), put.replace(/\$\{(\w+)\}/g, "$$$1")));
  },
  reverse: (a) => known([...list(a)].reverse()),
  setproduct: (...args) =>
    known(
      args
        .reduce<Value[][]>((sets, arg) => sets.flatMap((set) => list(arg).map((one) => [...set, one])), [[]])
        .map((set) => known(set)),
    ),
  setsubtract: (a, b) => {
    const gone = new Set(list(b).map(mark));
    return known(list(a).filter((one) => !gone.has(mark(one))));
  },
  setunion: (...args) => known(distinct(args.flatMap((arg) => list(arg)))),
  slice: (a, b, c) => known(list(a).slice(number(b), number(c))),
  sort: (a) => strings(list(a).map(text).sort()),
  split: (a, b) => strings(text(b).split(text(a))),
  startswith: (a, b) => known(text(a).startsWith(text(b))),
  substr: (a, b, c) => {
    const [from, start, size] = [text(a), number(b), number(c)];
    return known(size < 0 ? from.slice(start) : from.slice(start).slice(0, size));
  },
  title: (a) => known(text(a).replace(/\b\w/g, (one) => one.toUpperCase())),
  tobool: (a) => (data(a) === null ? NULL : known(text(a) === "true")),
  tolist: (a) => known(list(a), a!.from),
  tomap: (a) => a!,
  tonumber: (a) => (data(a) === null ? NULL : known(number(a))),
  toset: (a) => known(distinct(list(a)), a!.from),
  tostring: (a) => (data(a) === null ? NULL : known(text(a))),
  trim: (a, b) => known(trimmed(text(a), text(b), true, true)),
  trimprefix: (a, b) => known(text(a).startsWith(text(b)) ? text(a).slice(text(b).length) : text(a)),
  trimspace: (a) => known(text(a).trim()),
  trimsuffix: (a, b) => known(text(b) && text(a).endsWith(text(b)) ? text(a).slice(0, -text(b).length) : text(a)),
  upper: (a) => known(text(a).toUpperCase()),
  values: (a) => {
    const found = data(a);
    if (found instanceof Repeated) return a!;
    return known([...map(a)].sort(([one], [other]) => (one < other ? -1 : 1)).map(([, value]) => value));
  },
  zipmap: (a, b) => {
    const values = list(b);
    return known(new Map(list(a).map((key, index) => [text(key), values[index] ?? unknown()])));
  },
};

/** Calls one, keeping hold of what the arguments came from. */
export const call = (name: string, args: readonly Value[]): Value => {
  if (name === "nonsensitive" || name === "sensitive") {
    return name === "sensitive" ? unknown(args.flatMap(allFrom)) : (args[0] ?? unknown());
  }
  const run = Object.hasOwn(FUNCTIONS, name) ? FUNCTIONS[name] : undefined;
  const from = () => args.flatMap(allFrom);
  if (!run) return unknown(from());
  try {
    const answer = run(...args);
    const whole = answer.data;
    // Items of a list or map remember for themselves; text made out of others can't.
    const made = isList(whole) || isMap(whole) || whole instanceof Repeated || whole instanceof LazyObject;
    return made || args.includes(answer) || !textOf(answer) ? answer : { ...answer, from: from() };
  } catch {
    return unknown(from());
  }
};
