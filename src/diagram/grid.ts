/**
 * Mariner puts things with no Links in one long column. This stands them in a grid instead, each placed beside
 * another, and keeps them where they are when an update takes out what one was placed beside.
 */
import { type MarinerMap, parse } from "mariner-js";
import { withoutLinks } from "./check.ts";
import { type Line, type NodeLine, readLine, splitAttributes, unplace, writeLine } from "./lines.ts";

/** Room between two things in a grid, in Mariner's units. */
const GAP = 4;
const SIDE = /^(right-of|left-of|above|below):\s*([\w-]+)/;

type Box = MarinerMap["nodes"][number];

interface Node {
  readonly line: NodeLine;
  readonly parent: string | undefined;
  readonly depth: number;
}

const nodesOf = (lines: readonly Line[]): Map<string, Node> => {
  const open: string[] = [];
  const nodes = new Map<string, Node>();
  for (const line of lines) {
    if (line.kind === "close") open.pop();
    if (line.kind !== "node") continue;
    nodes.set(line.id, { line, parent: open.at(-1), depth: open.length });
    if (line.opens) open.push(line.id);
  }
  return nodes;
};

/** Sizes and places don't depend on Links for what has none, and routing them is slow. */
const boxesOf = async (lines: readonly Line[]) => {
  const { nodes } = await parse(withoutLinks(lines.map(writeLine)));
  return new Map(nodes.map((node) => [node.id, node]));
};

const beside = (line: NodeLine) => {
  for (const one of splitAttributes(line.attributes ?? "")) {
    const [, side, target] = SIDE.exec(one) ?? [];
    if (target) return { side, target };
  }
  return undefined;
};

const putBeside = (line: NodeLine, placement: string) => {
  unplace(line);
  const others = splitAttributes(line.attributes ?? "").filter((one) => one && !SIDE.test(one));
  line.attributes = [...others, placement].join(", ");
};

/** Rows as wide as the whole is deep, as near as can be. */
const gridOf = (ids: readonly string[], boxes: ReadonlyMap<string, Box>): string[][] => {
  const sizes = ids.map((id) => boxes.get(id)!.size);
  const area = sizes.reduce((sum, { width, depth }) => sum + (width + GAP) * (depth + GAP), 0);
  const widest = Math.max(Math.sqrt(area), ...sizes.map(({ width }) => width));
  const rows: string[][] = [];
  let used = 0;
  ids.forEach((id, index) => {
    const { width } = sizes[index]!;
    if (!rows.length || used + width > widest) {
      rows.push([]);
      used = 0;
    }
    rows.at(-1)!.push(id);
    used += width + GAP;
  });
  return rows;
};

/**
 * Puts the things in each Platform of a new diagram that have no Link, on them or on anything standing on them, in a
 * roughly square grid. The rest are left to Mariner, as is whatever is already placed.
 *
 * shortcut: Mariner leaves linked things where they fell in its column, so two far apart there still stretch a
 * Platform; if that bites, place the linked ones too.
 */
export const arrangeGrids = async (source: string): Promise<string> => {
  const lines = source.split("\n").map(readLine);
  const nodes = nodesOf(lines);
  const linked = new Set<string>();
  for (const line of lines)
    if (line.kind === "link")
      for (const end of [line.from, line.to])
        for (let at = end; at && !linked.has(at); at = nodes.get(at)?.parent) linked.add(at);

  // Subscriptions stand side by side already, so only what is on a Platform.
  const platforms = new Map<string, string[]>();
  const anchors = new Map<string, string>();
  for (const [id, { line, parent }] of nodes) {
    if (parent === undefined || beside(line)) continue;
    if (linked.has(id)) {
      anchors.set(parent, id);
      continue;
    }
    platforms.set(parent, [...(platforms.get(parent) ?? []), id]);
  }
  // The deepest first, as a Platform's size depends on how what is on it is arranged.
  const depths = [...new Set([...platforms.keys()].map((id) => nodes.get(id)!.depth))].sort((a, b) => b - a);
  for (const depth of depths) {
    const level = [...platforms].filter(
      ([id, ids]) => nodes.get(id)!.depth === depth && (ids.length > 1 || anchors.has(id)),
    );
    if (!level.length) continue;
    const boxes = await boxesOf(lines);
    for (const [platform, ids] of level) {
      // By what is left to Mariner, or else it stands wherever in the column the first of the grid was.
      const anchor = anchors.get(platform);
      if (anchor) putBeside(nodes.get(ids[0]!)!.line, `below: ${anchor}, gap: ${GAP}`);
      const rows = gridOf(ids, boxes);
      rows.forEach((row, at) => {
        row.forEach((id, column) => {
          if (column) putBeside(nodes.get(id)!.line, `right-of: ${row[column - 1]}, gap: ${GAP}`);
        });
        const above = rows[at - 1];
        if (!above) return;
        // `below` counts from the foot of the first of the row above, which may not be its deepest.
        const deepest = Math.max(...above.map((id) => boxes.get(id)!.size.depth));
        const gap = GAP + deepest - boxes.get(above[0]!)!.size.depth;
        putBeside(nodes.get(row[0]!)!.line, `below: ${above[0]}, gap: ${gap}`);
      });
    }
  }
  return lines.map(writeLine).join("\n");
};

/**
 * Gives whatever an update left with nothing to be beside, a new thing to be beside that keeps it where it was: what
 * that was beside in turn, or else the first of those left in the same position.
 */
export const holdPlaces = async (before: string, after: string): Promise<string> => {
  const old = before.split("\n").map(readLine);
  const lines = after.split("\n").map(readLine);
  const was = nodesOf(old);
  const nodes = nodesOf(lines);
  const stayed = (id: string, parent: string | undefined) =>
    nodes.get(id)?.parent === parent && was.get(id)?.parent === parent;

  const orphans = [...was].flatMap(([id, { line, parent }]) => {
    const gone = beside(line)?.target;
    return gone && stayed(id, parent) && !stayed(gone, parent) ? [{ id, parent, gone }] : [];
  });
  if (!orphans.length) return after;

  const boxes = await boxesOf(old);
  /** The first of those left, for each that went with nothing to be beside. */
  const heirs = new Map<string, string>();
  for (const { id, parent, gone } of orphans) {
    let at: string | undefined = gone;
    const seen = new Set<string>();
    let top = gone;
    while (at !== undefined && !stayed(at, parent) && !seen.has(at)) {
      seen.add(at);
      top = at;
      const line: NodeLine | undefined = was.get(at)?.line;
      at = line && beside(line)?.target;
    }
    const heir = heirs.get(top);
    const target = at !== undefined && stayed(at, parent) ? at : heir;
    if (target === undefined) {
      heirs.set(top, id);
      continue;
    }
    const [from, to] = [boxes.get(target), boxes.get(id)];
    if (!from || !to) continue;
    const [x, y] = [to.position.x - from.position.x, to.position.y - from.position.y];
    const across = x - from.size.width;
    const down = y - from.size.depth;
    const placement =
      y === 0 && across >= 0
        ? `right-of: ${target}, gap: ${across}`
        : x === 0 && down >= 0
          ? `below: ${target}, gap: ${down}`
          : `right-of: ${target}, gap: 0, nudge: ${across},${y}`;
    putBeside(nodes.get(id)!.line, placement);
  }
  return lines.map(writeLine).join("\n");
};
