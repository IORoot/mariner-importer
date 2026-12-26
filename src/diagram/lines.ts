/**
 * A Source as its lines. Mariner writes one statement to a line, so a line can be added, changed or taken out
 * and the rest left exactly as the author wrote it.
 */

export interface NodeLine {
  readonly kind: "node";
  indent: string;
  type: string;
  readonly id: string;
  /** Without its quotes; as written, so with `\n` for a new line. */
  label: string | undefined;
  /** What is between the `[ ]`. */
  attributes: string | undefined;
  opens: boolean;
  comment: string;
}

export interface LinkLine {
  readonly kind: "link";
  text: string;
  readonly from: string;
  readonly to: string | undefined;
  readonly id: string | undefined;
}

export interface OtherLine {
  readonly kind: "other" | "close";
  text: string;
}

export type Line = NodeLine | LinkLine | OtherLine;

const ID = String.raw`[A-Za-z_](?:\w|-(?![-.]))*`;
const OPERATOR = String.raw`(?:\|o|\|\||\}o|\}\|)(?:--|\.\.)(?:o\||\|\||o\{|\|\{)|<-->|-->|---|-\.->|==>`;
const NODE = new RegExp(String.raw`^(\s*)(${ID})\s+(${ID})(?:\s*"([^"]*)")?(?:\s*\[(.*)\])?\s*(\{)?\s*(%%.*)?$`);
const LINK = new RegExp(String.raw`^\s*(${ID}|-?\d+\s*,\s*-?\d+)\s*(?:${OPERATOR})\s*(${ID})?`);

export const readLine = (text: string): Line => {
  if (/^\s*\}/.test(text)) return { kind: "close", text };
  const link = LINK.exec(text);
  if (link) {
    const id = /\[(?:.*[,\s])?id:\s*([\w-]+)[^\]]*\]\s*(?:%%.*)?$/.exec(text)?.[1];
    return { kind: "link", text, from: link[1]!, to: link[2], id };
  }
  const node = NODE.exec(text);
  if (!node) return { kind: "other", text };
  const [, indent, type, id, label, attributes, brace, comment] = node;
  return {
    kind: "node",
    indent: indent!,
    type: type!,
    id: id!,
    label,
    attributes,
    opens: Boolean(brace),
    comment: comment ?? "",
  };
};

type Side = "left" | "top" | "right" | "bottom";

/**
 * A Link's text with the route it is to take: the side it leaves, the side it enters and the corners between, from the
 * diagram's corner. Links whose routes run over each other draw as one line that forks, so give each trunk its own.
 */
export const routed = (
  text: string,
  from: Side,
  to: Side,
  via: readonly { readonly x: number; readonly y: number }[],
): string => {
  const at = text.lastIndexOf("[") + 1;
  const corners = via.map(({ x, y }) => `${x},${y}`).join(" ");
  return `${text.slice(0, at)}from: ${from}, to: ${to}, via: ${corners}, ${text.slice(at)}`;
};

const ROUTE = /from: \w+, to: \w+, via: (?:-?\d+,-?\d+ ?)+, /;

/** A Link's new text with the route the old one took, if it had one. */
export const rerouted = (text: string, old: string): string => {
  const at = text.lastIndexOf("[") + 1;
  return `${text.slice(0, at)}${ROUTE.exec(old)?.[0] ?? ""}${text.slice(at)}`;
};

/** A Link's text without a route as `routed` writes one, for when an end has moved from where it was made. */
export const unrouted = (text: string): string => text.replace(ROUTE, "");

export const writeLine = (line: Line): string => {
  if (line.kind !== "node") return line.text;
  const { indent, type, id, label, attributes, opens, comment } = line;
  const parts = [
    type,
    id,
    label === undefined ? "" : `"${label}"`,
    attributes ? `[${attributes}]` : "",
    opens ? "{" : "",
    comment,
  ];
  return indent + parts.filter(Boolean).join(" ");
};

/** `key: value` pairs and flags, as Mariner divides them: only a comma before a word ends a value. */
export const splitAttributes = (attributes: string): string[] =>
  attributes.split(/,\s*(?=[A-Za-z_])/).map((one) => one.trim());

const RELATIVE = /^(right-of|left-of|above|below|also-in):\s*(.*)$/;

/** Takes out whatever places a node beside, or shares it with, one of `ids`; without `ids`, whatever places it at all. */
export const unplace = (line: NodeLine, ids?: ReadonlySet<string>): void => {
  if (!line.attributes) return;
  const all = splitAttributes(line.attributes);
  const isGone = (one: string) => {
    const [, , target] = RELATIVE.exec(one) ?? [];
    return target !== undefined && (!ids || target.split(/[\s,]+/).some((id) => ids.has(id)));
  };
  const wasBeside = all.some((one) => isGone(one) && !one.startsWith("also-in"));
  const left = all.filter(
    (one) => !isGone(one) && !(wasBeside && /^gap:/.test(one)) && (ids || !/^(at|nudge|gap):/.test(one)),
  );
  line.attributes = left.length ? left.join(", ") : undefined;
};
