/** Writes imported infrastructure into a Source, new or existing, leaving alone whatever the author did to it. */
import {
  type ImportedLink,
  type ImportedNode,
  type Infrastructure,
  linkKey,
  type LinkMeaning,
} from "../infrastructure.ts";
import {
  type Line,
  type LinkLine,
  type NodeLine,
  readLine,
  rerouted,
  splitAttributes,
  unplace,
  unrouted,
  writeLine,
} from "./lines.ts";
import { emptyRecord, type ImportRecord, type RecordedLink, type RecordedNode } from "./record.ts";

export interface Diagram {
  readonly source: string;
  readonly record: ImportRecord;
}

/** What was done, by the label or id a person would know each thing by. */
export interface Changes {
  readonly added: readonly string[];
  readonly removed: readonly string[];
  readonly changed: readonly string[];
  /** Left out because the author deleted them. */
  readonly kept: readonly string[];
  /** Kept as they were, as the import didn't read them. */
  readonly unread: readonly string[];
}

export interface WrittenDiagram extends Diagram {
  readonly changes: Changes;
}

const OPENING = "%% Made by mariner-importer. Import again to update it: your own changes are kept.";
const STEP = "  ";

/** A label as it can be written between quotes. */
const asLabel = (text: string) => text.replaceAll('"', "'").replaceAll("<", "&lt;").replaceAll("\n", "\\n");

const asId = (text: string): string => {
  const id = text
    .replace(/[^A-Za-z0-9_]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .toLowerCase();
  return /^[a-z_]/.test(id) ? id : `n-${id || "ode"}`;
};

const iconAttribute = (icon: string) => `icon: https://cdn.simpleicons.org/${icon} on top`;

/** Green and red are kept for allow and deny. */
const COLOURS: Record<LinkMeaning, string> = {
  part: "#2563eb",
  guards: "#6b7280",
  certificate: "#7c3aed",
  allows: "#16a34a",
  denies: "#dc2626",
};

const linkText = (
  id: string,
  from: string,
  to: string,
  {
    operator,
    label,
    meaning,
  }: Pick<ImportedLink, "operator" | "label"> & { readonly meaning?: LinkMeaning | undefined },
) => {
  const said = label === undefined ? "" : /^[\w][\w /-]*$/.test(label) ? ` : ${label}` : ` : "${asLabel(label)}"`;
  const colour = meaning ? `color: ${COLOURS[meaning]}, ` : "";
  // Moving arrows on a deny Link would look like traffic getting through.
  const still = meaning === "allows" || meaning === "denies" ? "traffic: none, " : "";
  return `${from} ${operator} ${to}${said} [${colour}${still}id: ${id}]`;
};

class Page {
  lines: Line[];

  constructor(source: string | undefined) {
    this.lines = (source ?? `${OPENING}\n`).split("\n").map(readLine);
  }

  node(id: string): NodeLine | undefined {
    return this.lines.find((line): line is NodeLine => line.kind === "node" && line.id === id);
  }

  link(id: string): LinkLine | undefined {
    return this.lines.find((line): line is LinkLine => line.kind === "link" && line.id === id);
  }

  /** Every node's id with that of the Platform it is written in. */
  parents(): Map<string, string | undefined> {
    const open: string[] = [];
    const found = new Map<string, string | undefined>();
    for (const line of this.lines) {
      if (line.kind === "close") open.pop();
      if (line.kind !== "node") continue;
      found.set(line.id, open.at(-1));
      if (line.opens) open.push(line.id);
    }
    return found;
  }

  ids(): Set<string> {
    return new Set(this.lines.flatMap((line) => (line.kind === "node" || line.kind === "link" ? (line.id ?? []) : [])));
  }

  /** Where a node's statement starts, and the line after its last. */
  span(node: NodeLine): [number, number] {
    const start = this.lines.indexOf(node);
    if (!node.opens) return [start, start + 1];
    let depth = 0;
    for (let at = start; at < this.lines.length; at++) {
      const line = this.lines[at]!;
      if (line.kind === "node" && line.opens) depth++;
      if (line.kind === "close" && --depth === 0) return [start, at + 1];
    }
    return [start, this.lines.length];
  }

  /** Puts lines at the end of a Platform, or after the last node of all. */
  insert(lines: readonly Line[], parent: NodeLine | undefined): void {
    if (parent) {
      if (!parent.opens) {
        parent.opens = true;
        this.lines.splice(this.lines.indexOf(parent) + 1, 0, { kind: "close", text: `${parent.indent}}` });
      }
      const [, end] = this.span(parent);
      this.lines.splice(end - 1, 0, ...indented(lines, parent.indent + STEP));
      return;
    }
    let at = this.lines.findLastIndex((line) => line.kind === "node" || line.kind === "close") + 1;
    if (!at) {
      const link = this.lines.findIndex((line) => line.kind === "link");
      const blank = this.lines.findLastIndex((line) => line.kind === "node" || writeLine(line).trim() !== "") + 1;
      at = link < 0 ? blank : link;
    }
    this.lines.splice(at, 0, ...indented(lines, ""));
  }

  addLink(line: LinkLine): void {
    const last = this.lines.findLastIndex((one) => one.kind === "link");
    if (last >= 0) {
      this.lines.splice(last + 1, 0, line);
      return;
    }
    while (this.lines.length && writeLine(this.lines.at(-1)!).trim() === "") this.lines.pop();
    this.lines.push({ kind: "other", text: "" }, line, { kind: "other", text: "" });
  }

  /** Takes a node out, but leaves what is written in it to its Platform. */
  remove(id: string): void {
    const node = this.node(id);
    if (!node) return;
    const [start, end] = this.span(node);
    const inside = node.opens ? this.lines.slice(start + 1, end - 1) : [];
    this.lines.splice(start, end - start, ...indented(inside, node.indent));
    this.lines = this.lines.filter((line) => line.kind !== "link" || (line.from !== id && line.to !== id));
    // Beside something in the same Platform, or beside nothing.
    for (const line of this.lines) if (line.kind === "node") unplace(line, new Set([id]));
  }

  move(node: NodeLine, parent: NodeLine | undefined): void {
    const [start, end] = this.span(node);
    const lines = this.lines.splice(start, end - start);
    unplace(node);
    for (const line of this.lines) if (line.kind === "node") unplace(line, new Set([node.id]));
    this.insert(lines, parent);
  }

  toString(): string {
    return `${this.lines.map(writeLine).join("\n").trimEnd()}\n`;
  }
}

/** The same lines with the first at `indent`, and the rest moved with it. */
const indented = (lines: readonly Line[], indent: string): Line[] => {
  const first = lines.find((line) => writeLine(line).trim() !== "");
  const before = first ? /^\s*/.exec(writeLine(first))![0] : "";
  const shift = (text: string) => (text.startsWith(before) ? indent + text.slice(before.length) : text);
  for (const line of lines) {
    if (line.kind === "node") line.indent = shift(line.indent);
    else if (line.text.trim()) line.text = shift(line.text);
  }
  return [...lines];
};

/** A key without the Platform that sets it apart from the same thing on others. */
const withoutPlace = (key: string) => key.split(" @ ")[0]!;

/** Gives the old record the keys that things have now, if `moved` or where they stand says they are the same. */
const carried = (record: ImportRecord, { moved, nodes }: Infrastructure): ImportRecord => {
  const wanted = new Set(nodes.map((node) => node.key));
  const taken = new Set(Object.keys(record.nodes).filter((key) => wanted.has(key)));
  const names = new Map<string, string>();
  const nameOf = (key: string) => names.get(key) ?? key;
  // A Platform comes before what stands on it here too, so its new key is known by then.
  for (const [key, { parent }] of Object.entries(record.nodes)) {
    if (wanted.has(key)) continue;
    const might = [key];
    for (const [from, to] of moved)
      if (key === from || (key.startsWith(from) && /^[.[ ]/.test(key.slice(from.length))))
        might.push(to + key.slice(from.length));
    const things = new Set(might.map(withoutPlace));
    const place = parent && nameOf(parent);
    const next =
      might.find((one) => wanted.has(one) && !taken.has(one)) ??
      nodes.find((one) => things.has(withoutPlace(one.key)) && one.parent === place && !taken.has(one.key))?.key;
    if (next === undefined) continue;
    names.set(key, next);
    taken.add(next);
  }
  if (!names.size) return record;
  const renamed = Object.entries(record.nodes).map(([key, node]) => {
    return [nameOf(key), { ...node, ...(node.parent && { parent: nameOf(node.parent) }) }] as const;
  });
  const links = Object.entries(record.links).map(
    ([key, link]) => [linkKey(key.split(" & ").map(nameOf)), link] as const,
  );
  return { ...record, nodes: Object.fromEntries(renamed), links: Object.fromEntries(links) };
};

export const writeDiagram = (infrastructure: Infrastructure, existing?: Diagram): WrittenDiagram => {
  const page = new Page(existing?.source);
  const before = carried(existing?.record ?? emptyRecord(), infrastructure);
  const wanted = new Map(infrastructure.nodes.map((node) => [node.key, node]));
  const { reading, groupBy } = infrastructure;
  const isRegrouped = existing !== undefined && existing.record.groupBy !== groupBy;
  const wantedLinks = new Set(infrastructure.links.map((link) => link.key));
  /** The ids of what has moved because of how the diagram is grouped. */
  const regrouped = new Set<string>();
  /** The ids of all that has moved. */
  const movedIds = new Set<string>();
  const changes = {
    added: [] as string[],
    removed: [] as string[],
    changed: [] as string[],
    kept: [] as string[],
    unread: [] as string[],
  };
  const nodes: Record<string, RecordedNode> = {};
  const links: Record<string, RecordedLink> = {};
  const said = ({ label }: { readonly label: string }) => label.replaceAll("\\n", " ").replaceAll("\n", " ");

  const taken = page.ids();
  const freeId = (hint: string): string => {
    const base = asId(hint);
    let id = base;
    for (let at = 2; taken.has(id); at++) id = `${base}-${at}`;
    taken.add(id);
    return id;
  };

  // Which node on the page is which, by key. One that has gone was deleted, unless it was only given a new id.
  const parentsBefore = page.parents();
  const idOf = new Map<string, string>();
  const recordedIds = new Set(Object.values(before.nodes).map((node) => node.id));
  const claimed = new Set<string>();
  for (const [key, node] of Object.entries(before.nodes)) {
    if (node.deleted) continue;
    if (page.node(node.id)) {
      idOf.set(key, node.id);
      continue;
    }
    const alike = page.lines.filter(
      (line): line is NodeLine =>
        line.kind === "node" &&
        line.type === node.type &&
        line.label === asLabel(node.label) &&
        !recordedIds.has(line.id) &&
        !claimed.has(line.id),
    );
    if (alike.length !== 1) continue;
    idOf.set(key, alike[0]!.id);
    claimed.add(alike[0]!.id);
  }
  const lineOf = (key: string | undefined) => {
    const id = key === undefined ? undefined : idOf.get(key);
    return id === undefined ? undefined : page.node(id);
  };
  /** Those still where the importer put them. */
  const unmoved = new Set(
    Object.entries(before.nodes).flatMap(([key, node]) => {
      const id = idOf.get(key);
      return id !== undefined && parentsBefore.get(id) === (node.parent && idOf.get(node.parent)) ? [key] : [];
    }),
  );

  /** Whether a thing that is read moves to where the grouping now has it, though nothing moves otherwise. */
  const regroups = ({ key, parent }: ImportedNode): boolean => {
    const recorded = before.nodes[key];
    if (!reading || !recorded?.parent || recorded.parent === parent || !unmoved.has(key)) return false;
    // Placed by hand is moved by the author.
    const byHand = (one: string) => one.startsWith("at:") && one !== `at: ${recorded.at}`;
    if (splitAttributes(lineOf(key)!.attributes ?? "").some(byHand)) return false;
    if (groupBy === undefined) return isRegrouped;
    // Leaving a Platform with no Link to it would lose where it was, if that wasn't read this time.
    return reading.isWhole || wantedLinks.has(linkKey([key, recorded.parent]));
  };
  /** Whether one of two ids on the page stands on the other. */
  const isNested = (a: string, b: string) => {
    const parents = page.parents();
    const isOn = (inner: string, outer: string) => {
      for (let at = parents.get(inner); at; at = parents.get(at)) if (at === outer) return true;
      return false;
    };
    return isOn(a, b) || isOn(b, a);
  };

  // What isn't among the Nodes but stays: not gone, or a Platform with something on it that isn't.
  const staying = new Set<string>();
  const stay = (key: string | undefined) => {
    if (key === undefined || staying.has(key) || wanted.has(key) || !before.nodes[key]) return;
    staying.add(key);
    stay(before.nodes[key].parent);
  };
  if (reading)
    for (const [key, node] of Object.entries(before.nodes)) {
      if (wanted.has(key) || reading.fate(key) === "gone") continue;
      if (idOf.has(key)) stay(key);
      // Nothing stands on what the author deleted.
      else staying.add(key);
    }
  const removed = new Set<string>();
  /** Links that go because an end of theirs has, not because the author took them out. */
  const cut = new Set<string>();
  for (const [key, node] of Object.entries(before.nodes)) {
    if (wanted.has(key)) continue;
    if (staying.has(key)) {
      const isDeleted = node.deleted || !idOf.has(key);
      nodes[key] = isDeleted ? { ...node, deleted: true } : { ...node, id: idOf.get(key)! };
      if (!isDeleted && reading!.fate(key) !== "there") changes.unread.push(said(node));
      continue;
    }
    removed.add(key);
    const id = idOf.get(key);
    if (id === undefined) continue;
    if (reading)
      for (const [linkKey, link] of Object.entries(before.links)) {
        const line = page.link(link.id);
        if (!line || (line.from !== id && line.to !== id)) continue;
        cut.add(linkKey);
        changes.removed.push(`${line.from} ${link.operator} ${line.to}`);
      }
    page.remove(id);
    idOf.delete(key);
    changes.removed.push(said(node));
  }

  /** The nearest Platform that is on the page. */
  const standing = (node: ImportedNode): string | undefined => {
    let at = node.parent;
    while (at !== undefined && !idOf.has(at)) at = wanted.get(at)?.parent;
    return at;
  };
  // A new Platform only for things that are staying where they are would be empty.
  const platforms = new Set<string>();
  const filled = new Set<string>();
  if (reading && existing)
    for (const node of [...infrastructure.nodes].reverse()) {
      if (node.parent === undefined) continue;
      platforms.add(node.parent);
      // New, or about to move because its Platform has gone.
      const recorded = before.nodes[node.key];
      const arrives = !recorded || (recorded.parent !== undefined && removed.has(recorded.parent)) || regroups(node);
      if (arrives && (!platforms.has(node.key) || filled.has(node.key))) filled.add(node.parent);
    }
  for (const node of infrastructure.nodes) {
    const { key, type, icon } = node;
    const recorded = before.nodes[key];
    if (!recorded && platforms.has(key) && !filled.has(key)) continue;
    const label = recorded && reading?.unnamed.has(key) ? recorded.label : node.label;
    const entry = { type, label, ...(icon && { icon }) };
    const line = lineOf(key);
    if (recorded && !line) {
      nodes[key] = { ...recorded, ...entry, ...(node.parent && { parent: node.parent }), deleted: true };
      changes.kept.push(said(node));
      continue;
    }
    const parent = standing(node);
    if (recorded && line) {
      let isChanged = false;
      if (line.label === asLabel(recorded.label) && recorded.label !== label) {
        line.label = asLabel(label);
        isChanged = true;
      }
      if (line.type === recorded.type && recorded.type !== type) {
        line.type = type;
        isChanged = true;
      }
      const attributes = splitAttributes(line.attributes ?? "").filter(Boolean);
      const isOurs = recorded.icon
        ? attributes.includes(iconAttribute(recorded.icon))
        : !attributes.some((one) => one.startsWith("icon:"));
      if (recorded.icon !== icon && isOurs) {
        const others = attributes.filter((one) => !recorded.icon || one !== iconAttribute(recorded.icon));
        line.attributes = [...others, ...(icon ? [iconAttribute(icon)] : [])].join(", ") || undefined;
        isChanged = true;
      }
      // Where reading may have missed something, only a Platform that has gone moves what stood on it.
      const isRegrouping = regroups(node);
      const stays = reading && !isRegrouping && !(recorded.parent && removed.has(recorded.parent));
      if (!stays && unmoved.has(key) && page.parents().get(line.id) !== (parent && idOf.get(parent))) {
        page.move(line, lineOf(parent));
        movedIds.add(line.id);
        if (isRegrouping) regrouped.add(line.id);
        isChanged = true;
      }
      if (isChanged) changes.changed.push(said(node));
      const on = stays ? recorded.parent : parent;
      nodes[key] = { id: line.id, ...entry, ...(on && { parent: on }), ...(recorded.at && { at: recorded.at }) };
      continue;
    }
    const id = freeId(node.idHint);
    const beside = node.rightOf === undefined ? undefined : idOf.get(node.rightOf);
    const isBeside = beside !== undefined && page.parents().get(beside) === (parent && idOf.get(parent));
    const attributes = [
      ...(icon ? [iconAttribute(icon)] : []),
      ...(isBeside ? [`right-of: ${beside}`, "gap: 12"] : []),
    ];
    const made: NodeLine = {
      kind: "node",
      indent: "",
      type,
      id,
      label: asLabel(label),
      attributes: attributes.join(", ") || undefined,
      opens: false,
      comment: "",
    };
    page.insert([made], lineOf(parent));
    idOf.set(key, id);
    nodes[key] = { id, ...entry, ...(parent && { parent }) };
    if (existing) changes.added.push(said(node));
  }

  for (const [key, link] of Object.entries(before.links)) {
    if (wantedLinks.has(key) || cut.has(key)) continue;
    const line = page.link(link.id);
    // A thing now stands on what this joined it to, which says the same.
    const isStoodOn = line?.to && (regrouped.has(line.from) || regrouped.has(line.to)) && isNested(line.from, line.to);
    if (reading && !isStoodOn) {
      const ends = line ? [line.from, line.to] : [];
      const isHeld = [...staying].some((one) => ends.includes(idOf.get(one)!));
      if (!reading.isWhole || reading.links.has(key) || isHeld) {
        links[key] = link.deleted || !line ? { ...link, deleted: true } : link;
        if (line && !reading.links.has(key)) changes.unread.push(`${line.from} ${link.operator} ${line.to}`);
        continue;
      }
      if (line && !link.deleted) changes.removed.push(`${line.from} ${link.operator} ${line.to}`);
    }
    if (line && !link.deleted) page.lines.splice(page.lines.indexOf(line), 1);
  }
  for (const { key, from, to, operator, label, meaning } of infrastructure.links) {
    const [start, end] = [idOf.get(from), idOf.get(to)];
    const recorded = before.links[key];
    const entry = { operator, ...(label !== undefined && { label }), ...(meaning && { meaning }) };
    const line = recorded && page.link(recorded.id);
    if (recorded && line && start && end) {
      if (reading && !reading.isWhole) {
        links[key] = recorded;
        continue;
      }
      // Records from before meanings were kept can't say it has changed.
      const was = { ...recorded, meaning: recorded.meaning ?? meaning };
      const same = recorded.operator === operator && recorded.label === label && was.meaning === meaning;
      const direction = line.from === start ? [start, end] : [end, start];
      // Only a line that is just as it was written is written again.
      if (!same && unrouted(line.text).trim() === linkText(recorded.id, direction[0]!, direction[1]!, was)) {
        const text = linkText(recorded.id, start, end, { ...entry, meaning });
        // A route has a direction, so one that now runs the other way is left to Mariner.
        line.text = line.from === start ? rerouted(text, line.text) : text;
        changes.changed.push(`${start} ${operator} ${end}`);
      }
      links[key] = { id: recorded.id, ...entry };
    } else if (recorded || !start || !end) {
      links[key] = { id: recorded?.id ?? freeId(`link-${start ?? "gone"}-${end ?? "gone"}`), ...entry, deleted: true };
    } else if (!(reading && isNested(start, end))) {
      // Not to what it still stands on; that comes when it moves.
      const id = freeId(`link-${start}-${end}`);
      page.addLink({ kind: "link", text: linkText(id, start, end, { ...entry, meaning }), from: start, to: end, id });
      links[key] = { id, ...entry };
      if (existing) changes.added.push(`${start} ${operator} ${end}`);
    }
  }

  // A route is made of places, so it is no good once an end has gone elsewhere.
  for (const line of page.lines)
    if (line.kind === "link" && (movedIds.has(line.from) || movedIds.has(line.to ?? "")))
      line.text = unrouted(line.text);

  // An update that changes nothing leaves the file as it was, down to its last blank line.
  const source = page.toString();
  const isSame = existing && source.trimEnd() === existing.source.trimEnd();
  return {
    source: isSame ? existing.source : source,
    record: { ...emptyRecord(), importType: infrastructure.importType, ...(groupBy && { groupBy }), nodes, links },
    changes,
  };
};
