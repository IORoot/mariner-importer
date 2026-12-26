/**
 * Diagrams made before `arrange.ts` stand things in grids, each placed beside another. This keeps them where they are
 * when an update takes out what one was placed beside.
 */
import { type MarinerMap, parse } from "mariner-js";
import { withoutLinks } from "./check.ts";
import { type Line, type NodeLine, readLine, splitAttributes, unplace, writeLine } from "./lines.ts";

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
