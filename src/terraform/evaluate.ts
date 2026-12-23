/** Works out Terraform expressions as far as they can be without running Terraform. */
import { type Expression, parseTemplate } from "./expression.ts";
import { call } from "./functions.ts";
import type { Json, JsonObject } from "./files.ts";
import {
  allFrom,
  Block,
  isKnown,
  isList,
  isMap,
  known,
  LazyObject,
  NULL,
  type Reference,
  Repeated,
  textOf,
  unknown,
  type Value,
  withFrom,
} from "./value.ts";

/** What a name at the start of an expression stands for. */
export interface Scope {
  lookup(name: string): Value;
  /** Hears of an expression that couldn't be read. */
  complain(message: string): void;
}

/** A scope with more names in it. */
export const within = (scope: Scope, names: ReadonlyMap<string, Value>): Scope => ({
  lookup: (name) => names.get(name) ?? scope.lookup(name),
  complain: (message) => scope.complain(message),
});

/** What a value that isn't there gives: null, but `try` passes over it. */
const MISSING: Value = known(null);

const longer = (from: readonly Reference[], name: string): readonly Reference[] =>
  from.length === 1 ? [{ resource: from[0]!.resource, path: `${from[0]!.path}.${name}` }] : from;

export const get = (value: Value, name: string): Value => {
  const { data } = value;
  if (data === undefined) return unknown(longer(value.from, name));
  if (data instanceof LazyObject) return withFrom(data.get(name), value.from);
  if (data instanceof Repeated) return withFrom(get(data.one, name), value.from);
  if (isMap(data)) {
    const found = data.get(name);
    if (found) return withFrom(found, value.from);
    if (!(data instanceof Block)) return MISSING;
    const { resource, path } = data.reference;
    return unknown([{ resource, path: `${path}.${name}` }]);
  }
  // `list.name` is an old way of writing `list[*].name`.
  if (isList(data) && data.length) return known(data.map((one) => get(one, name)));
  return MISSING;
};

const index = (value: Value, key: Value): Value => {
  const { data } = value;
  if (data instanceof Repeated) return withFrom(data.one, value.from);
  const at = textOf(key);
  if (at === undefined) {
    const items = isList(data) ? data : isMap(data) ? [...data.values()] : [];
    // Which item can't be known; if they are all much alike, one speaks for the rest.
    return items.length === 1 ? items[0]! : unknown(allFrom(value));
  }
  if (isList(data)) {
    const found = data[Number(at)];
    return found ? withFrom(found, value.from) : MISSING;
  }
  return get(value, at);
};

const isBlank = ({ data }: Value): boolean =>
  data === null || data === "" || (isList(data) && !data.length) || (isMap(data) && !data.size);

const choose = (test: Value, yes: Value, no: Value): Value => {
  if (isKnown(test) && typeof test.data !== "object") return String(test.data) === "true" ? yes : no;
  const numbers = [yes.data, no.data];
  if (numbers.includes(0) && numbers.includes(1)) return { from: [], optional: true };
  // One of them is nothing: show what there may be.
  if (isBlank(no)) return yes;
  if (isBlank(yes)) return no;
  return unknown([...allFrom(yes), ...allFrom(no)]);
};

const binary = (operator: string, left: Value, right: Value): Value => {
  const [a, b] = [left.data, right.data];
  const from = [...allFrom(left), ...allFrom(right)];
  if (operator === "&&" && (a === false || b === false)) return known(false);
  if (operator === "||" && (a === true || b === true)) return known(true);
  if (a === undefined || b === undefined) return unknown(from);
  const plain = (one: unknown) => one === null || typeof one !== "object";
  if (operator === "==" || operator === "!=") {
    if (!plain(a) && !plain(b)) return unknown(from);
    const same = plain(a) && plain(b) && (a === b || (a !== null && b !== null && String(a) === String(b)));
    return known(same === (operator === "=="));
  }
  if (!plain(a) || !plain(b)) return unknown(from);
  if (operator === "&&") return known(String(a) === "true" && String(b) === "true");
  if (operator === "||") return known(String(a) === "true" || String(b) === "true");
  const [x, y] = [Number(a), Number(b)];
  if (Number.isNaN(x) || Number.isNaN(y)) return unknown(from);
  const answers: Readonly<Record<string, () => number | boolean>> = {
    "<": () => x < y,
    "<=": () => x <= y,
    ">": () => x > y,
    ">=": () => x >= y,
    "+": () => x + y,
    "-": () => x - y,
    "*": () => x * y,
    "/": () => x / y,
    "%": () => x % y,
  };
  return known(answers[operator]!());
};

const loop = (expression: Expression & { kind: "for" }, scope: Scope, each?: Value): Value => {
  const over = evaluate(expression.over, scope, each);
  const { data } = over;
  const { names } = expression;
  const inner = (key: Value, value: Value) =>
    within(
      scope,
      new Map(
        names.length > 1
          ? [
              [names[0]!, key],
              [names[1]!, value],
            ]
          : [[names[0]!, value]],
      ),
    );

  if (!isList(data) && !isMap(data)) {
    if (data === null) return known(expression.key ? new Map() : []);
    // How many can't be known, so work out what one would be.
    const one = data instanceof Repeated ? data.one : unknown(over.from);
    return known(new Repeated(evaluate(expression.value, inner(unknown(), one), each)));
  }
  const pairs: [Value, Value][] = isMap(data)
    ? [...data].map(([key, value]) => [known(key), value])
    : data.map((value, at) => [known(at), value]);
  const list: Value[] = [];
  const map = new Map<string, Value>();
  for (const [key, value] of pairs) {
    const here = inner(key, value);
    if (expression.when && evaluate(expression.when, here, each).data === false) continue;
    const made = evaluate(expression.value, here, each);
    list.push(made);
    if (!expression.key) continue;
    const name = textOf(evaluate(expression.key, here, each));
    if (name === undefined)
      return list.length === 1 && pairs.length === 1 ? known(new Repeated(made)) : unknown(allFrom(over));
    const before = map.get(name)?.data;
    map.set(name, expression.grouped ? known([...(isList(before) ? before : []), made]) : made);
  }
  return known(expression.key ? map : list);
};

/** `each` is what the item of the splat being worked out stands for. */
export const evaluate = (expression: Expression, scope: Scope, each?: Value): Value => {
  const run = (inner: Expression) => evaluate(inner, scope, each);
  switch (expression.kind) {
    case "literal":
      return known(expression.value);
    case "each":
      return each ?? unknown();
    case "name":
      return scope.lookup(expression.name);
    case "get":
      return get(run(expression.of), expression.name);
    case "index":
      return index(run(expression.of), run(expression.key));
    case "splat": {
      const of = run(expression.of);
      const rest = (one: Value) => evaluate(expression.rest, scope, one);
      if (isList(of.data)) return known(of.data.map(rest), of.from);
      if (of.data === null) return known([]);
      if (of.data instanceof Repeated) return known(new Repeated(rest(of.data.one)), of.from);
      return of.data === undefined ? rest(of) : known([rest(of)]);
    }
    case "if":
      return choose(run(expression.test), run(expression.yes), run(expression.no));
    case "binary":
      return binary(expression.operator, run(expression.left), run(expression.right));
    case "unary": {
      const of = run(expression.of);
      if (expression.operator === "!") return typeof of.data === "boolean" ? known(!of.data) : unknown(of.from);
      return typeof of.data === "number" ? known(-of.data) : unknown(of.from);
    }
    case "tuple":
      return known(expression.items.map(run));
    case "object": {
      const entries = expression.entries.map(([key, value]) => [textOf(run(key)), run(value)] as const);
      return known(new Map(entries.flatMap(([key, value]) => (key === undefined ? [] : [[key, value] as const]))));
    }
    case "for":
      return loop(expression, scope, each);
    case "template": {
      const parts = expression.parts.map(run);
      const from = parts.flatMap(allFrom);
      const texts = parts.map((part) => (typeof part.data === "boolean" ? String(part.data) : textOf(part)));
      if (!expression.directives && !texts.includes(undefined)) return known(texts.join(""), from);
      // Azure ids are paths, so `"${vnet.id}/subnets/app"` is the id of a part of that network.
      const part = /^\/(\w+)\/([^/]+)$/.exec(texts.slice(1).join(""));
      const whole = parts[0]!.from;
      const isPart = part && whole.length === 1 && whole[0]!.path === "id" && !texts.slice(1).includes(undefined);
      return unknown(isPart ? [{ resource: whole[0]!.resource, path: `${part[1]}.${part[2]}.id` }] : from);
    }
    case "call": {
      const { name } = expression;
      if (name === "try") {
        const values = expression.args.map(run);
        return values.find((value) => value !== MISSING) ?? MISSING;
      }
      if (name === "can") {
        const value = run(expression.args[0]!);
        return value === MISSING ? known(false) : isKnown(value) ? known(true) : unknown();
      }
      const args = expression.args.map(run);
      const last = args.at(-1);
      if (!expression.spread || !last) return call(name, args);
      const items = isList(last.data) ? last.data : last.data instanceof Repeated ? [last.data.one] : undefined;
      return items ? call(name, [...args.slice(0, -1), ...items]) : unknown(args.flatMap(allFrom));
    }
  }
};

const parsed = new Map<string, Expression>();

export const evaluateText = (text: string, scope: Scope): Value => {
  let expression = parsed.get(text);
  if (!expression) {
    try {
      expression = parseTemplate(text);
    } catch (error) {
      scope.complain(`Couldn't read an expression, so it counts as unknown. ${(error as Error).message}`);
      return unknown();
    }
    parsed.set(text, expression);
  }
  return evaluate(expression, scope);
};

/** `dynamic "name" { for_each, iterator, content }`, as the blocks it makes. */
const dynamicBlocks = (name: string, block: JsonObject, scope: Scope): Value[] => {
  const over = evaluateJson(block.for_each ?? null, scope);
  const iterator = typeof block.iterator === "string" ? block.iterator.replace(/^\$\{\s*|\s*\}$/g, "") : name;
  const content = [block.content].flat()[0] ?? {};
  const make = (key: Value, value: Value) => {
    const names = new Map([
      ["key", key],
      ["value", value],
    ] as const);
    return evaluateJson(content, within(scope, new Map([[iterator, known(names)]])));
  };
  const { data } = over;
  if (isMap(data)) return [...data].map(([key, value]) => make(known(key), value));
  if (isList(data)) return data.map((value, at) => make(isKnown(value) ? value : known(at), value));
  if (data === null) return [];
  const one = data instanceof Repeated ? data.one : unknown(over.from);
  return [make(unknown(), one)];
};

/** A block or attribute as `hcl2json` gives it. */
export const evaluateJson = (json: Json, scope: Scope): Value => {
  if (typeof json === "string") return evaluateText(json, scope);
  if (json === null) return NULL;
  if (typeof json !== "object") return known(json);
  if (Array.isArray(json)) return known(json.map((item) => evaluateJson(item, scope)));
  const entries = new Map<string, Value>();
  for (const [key, value] of Object.entries(json)) {
    if (key === "dynamic" && value && typeof value === "object" && !Array.isArray(value)) {
      for (const [name, blocks] of Object.entries(value)) {
        const before = entries.get(name)?.data;
        const made = [blocks].flat().flatMap((block) => dynamicBlocks(name, block as JsonObject, scope));
        entries.set(name, known([...(isList(before) ? before : []), ...made]));
      }
      continue;
    }
    const name = key.includes("${") ? textOf(evaluateText(key, scope)) : key;
    if (name !== undefined) entries.set(name, evaluateJson(value, scope));
  }
  return known(entries);
};
