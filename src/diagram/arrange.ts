/**
 * Places everything in a new diagram with `at`. In each Platform, security groups stand on the left, each level with what it
 * guards, then the Platforms and VMs, each Part stands in its owner's row to the right of them, and everything else is in rows below,
 * one for each type. A security group's rules are a list on it. Then routes the Links that are to share a line.
 */
import { parse } from "mariner-js";
import type { Infrastructure, ImportedNode } from "../infrastructure.ts";
import { withoutLinks } from "./check.ts";
import type { WrittenDiagram } from "./diagram.ts";
import { type Line, type LinkLine, readLine, routed, unplace, writeLine } from "./lines.ts";
import type { ImportRecord } from "./record.ts";

// In Mariner's units. `MARGIN` is what Mariner leaves after the last thing on a Platform.
const PAD = 6;
const MARGIN = 4;
const GAP = 14;
/** Between one group's trunk and the next. */
const LANE = 2;
/** How far below a row its trunk runs. */
const UNDER = 3;
/** Between a network and the Parts of what stands in it. */
const ASIDE = 20;
/** Between the rules in a list: any nearer and Mariner hides some of their labels, which are two lines. */
const LISTED = 6;

/** Everything on these is stacked. */
const NETWORK = /^azure-(vnet|subnet)$/;
const PLATFORM = /^azure-(subscription|resource-group|vnet|subnet)$/;

interface Spot {
  readonly x: number;
  readonly y: number;
}
interface Size {
  readonly width: number;
  readonly depth: number;
}
type Rect = Spot & Size;

/**
 * One trunk below each Node that has Parts level with it, with a fork up to each. A Part anywhere else, and the other
 * owners of a shared one, are left to Mariner, as a trunk there would cross what stands between.
 */
const routeTrunks = async (lines: Line[], { nodes, links }: Infrastructure, record: ImportRecord) => {
  const boxes = new Map(
    (await parse(withoutLinks(lines.map(writeLine)))).nodes.map((node) => [
      node.id,
      { ...node.position, ...node.size },
    ]),
  );
  const byKey = new Map(nodes.map((node) => [node.key, node]));
  const boxOf = (key: string) => boxes.get(record.nodes[key]!.id)!;
  const forks = new Map<string, { id: string; part: string; isFromPart: boolean }[]>();
  for (const { key, from, to, meaning } of links) {
    if (meaning !== "part") continue;
    const isFromPart = byKey.get(from)!.partOf === to;
    const [owner, part] = isFromPart ? [to, from] : [from, to];
    if (byKey.get(part)!.partOf !== owner || boxOf(part).y !== boxOf(owner).y) continue;
    forks.set(owner, [...(forks.get(owner) ?? []), { id: record.links[key]!.id, part, isFromPart }]);
  }
  for (const [owner, own] of forks) {
    const row = [owner, ...own.map(({ part }) => part)].map(boxOf);
    const y = Math.max(...row.map((box) => box.y + box.depth)) + UNDER;
    // Where Mariner has a Link meet the middle of a side.
    const under = (key: string): Spot => ({ x: boxOf(key).x + Math.floor(boxOf(key).width / 2), y });
    for (const { id, part, isFromPart } of own) {
      const line = lines.find((one): one is LinkLine => one.kind === "link" && one.id === id)!;
      const via = [under(owner), under(part)];
      line.text = routed(line.text, "bottom", "bottom", isFromPart ? via.reverse() : via);
    }
  }
};

/**
 * A trunk for each guard, in a lane of its own left of the networks, with a fork into each thing it guards. A guard
 * whose way there is blocked by another goes over the top.
 */
const routeGuards = async (lines: Line[], { nodes, links }: Infrastructure, record: ImportRecord) => {
  const byKey = new Map(nodes.map((node) => [node.key, node]));
  const boxes = new Map(
    (await parse(withoutLinks(lines.map(writeLine)))).nodes.map((node) => [
      node.id,
      { ...node.position, ...node.size },
    ]),
  );
  const boxOf = (key: string) => boxes.get(record.nodes[key]!.id)!;
  const solid = nodes.filter((node) => !PLATFORM.test(node.type) && record.nodes[node.key]?.at !== undefined);
  const trunks = new Map<string, { id: string; target: string; isFromTarget: boolean }[]>();
  for (const { key, from, to, meaning } of links) {
    if (meaning !== "guards") continue;
    const isFromTarget = byKey.get(from)!.type !== "azure-nsg";
    const [guard, target] = isFromTarget ? [to, from] : [from, to];
    const { type, parent } = byKey.get(target)!;
    // Anything else may have things to its left, so is left to Mariner.
    if (type !== "azure-vm" && type !== "azure-subnet" && byKey.get(parent ?? "")?.type !== "azure-subnet") continue;
    trunks.set(guard, [...(trunks.get(guard) ?? []), { id: record.links[key]!.id, target, isFromTarget }]);
  }
  /** The left of the outermost network a thing is in, or its own. */
  const leftOf = (key: string): number => {
    let found = key;
    for (let at = byKey.get(key)!.parent; at; at = byKey.get(at)!.parent)
      if (NETWORK.test(byKey.get(at)!.type)) found = at;
    return boxOf(found).x;
  };
  const corridors: number[] = [];
  for (const [index, [guard, own]] of [...trunks].entries()) {
    const box = boxOf(guard);
    const lane = Math.min(...own.map(({ target }) => leftOf(target))) - LANE * (index + 1);
    const mid = { x: box.x + Math.floor(box.width / 2), y: box.y + Math.floor(box.depth / 2) };
    const side = box.x + box.width <= lane ? "right" : "left";
    const [start, end] = side === "right" ? [box.x + box.width, lane] : [lane, box.x];
    /** Whether a stretch along `y` would run over another thing. */
    const isBlocked = (y: number, from: number, to: number) =>
      solid.some((node) => {
        const one = boxOf(node.key);
        return (
          node.key !== guard &&
          node.parent !== guard &&
          from < one.x + one.width &&
          one.x < to &&
          one.y - 1 < y &&
          y < one.y + one.depth + 1
        );
      });
    let over: number | undefined;
    if (isBlocked(mid.y, start, end)) {
      over = box.y - LANE;
      while (corridors.includes(over) || isBlocked(over, Math.min(start, mid.x), Math.max(end, mid.x))) over -= LANE;
      corridors.push(over);
    }
    for (const { id, target, isFromTarget } of own) {
      const line = lines.find((one): one is LinkLine => one.kind === "link" && one.id === id)!;
      const to = boxOf(target);
      const y = to.y + Math.floor(to.depth / 2);
      const via = [
        ...(over === undefined
          ? [{ x: lane, y: mid.y }]
          : [
              { x: mid.x, y: over },
              { x: lane, y: over },
            ]),
        { x: lane, y },
      ];
      const [first, last] = [over === undefined ? side : "top", "left"] as const;
      line.text = isFromTarget ? routed(line.text, last, first, via.reverse()) : routed(line.text, first, last, via);
    }
  }
};

/** The first `x` from the one given where a thing of this size overlaps nothing placed. */
const clear = (placed: readonly Rect[], { x, y, width, depth }: Rect): number => {
  for (;;) {
    const hit = placed.find(
      (one) => x < one.x + one.width + GAP && one.x < x + width + GAP && y < one.y + one.depth && one.y < y + depth,
    );
    if (!hit) return x;
    x = hit.x + hit.width + GAP;
  }
};

/** Which row a thing goes in: its type, or for a plain shape what its second line calls it. */
const kindOf = ({ type, label }: ImportedNode) =>
  type === "rectangle" ? (label.split("\n")[1] ?? "") : type.replace(/^azure-/, "");

export const arrange = async (written: WrittenDiagram, infrastructure: Infrastructure): Promise<WrittenDiagram> => {
  const { nodes } = infrastructure;
  const lines = written.source.split("\n").map(readLine);
  // Only Platforms' sizes depend on where things are, and those are worked out here.
  const sizes = new Map<string, Size>(
    (await parse(withoutLinks(lines.map(writeLine)))).nodes.map((node) => [node.id, node.size]),
  );
  const byKey = new Map(nodes.map((node) => [node.key, node]));
  const children = new Map<string | undefined, ImportedNode[]>();
  for (const node of nodes) children.set(node.parent, [...(children.get(node.parent) ?? []), node]);

  /** Where each is from the corner of what it stands on. */
  const spots = new Map<string, Spot>();
  const sizeOf = ({ key }: ImportedNode) => sizes.get(written.record.nodes[key]!.id)!;
  const isOn = (key: string, platform: string): boolean => {
    for (let at = byKey.get(key)?.parent; at; at = byKey.get(at)?.parent) if (at === platform) return true;
    return false;
  };
  /** How far down the diagram a thing is, if it and all it stands on have been placed. */
  const depthOf = (key: string): number | undefined => {
    let y = 0;
    for (let at: string | undefined = key; at; at = byKey.get(at)?.parent) {
      const spot = spots.get(at);
      if (!spot) return undefined;
      y += spot.y;
    }
    return y;
  };
  const put = (node: ImportedNode, x: number, y: number): Rect => {
    spots.set(node.key, { x, y });
    return { x, y, ...sizeOf(node) };
  };

  const resize = (platform: ImportedNode, placed: readonly Rect[]): void => {
    if (placed.length)
      sizes.set(written.record.nodes[platform.key]!.id, {
        width: Math.max(...placed.map((one) => one.x + one.width)) + MARGIN,
        depth: Math.max(...placed.map((one) => one.y + one.depth)) + MARGIN,
      });
  };
  /** A security group, or anything else that holds rules without being part of where things are. */
  const isGuard = (node: ImportedNode) =>
    !PLATFORM.test(node.type) && (node.type === "azure-nsg" || children.has(node.key));

  /** What each guard is joined to, and the room their lanes need. */
  const guarded = new Map<string, string[]>();
  for (const { from, to, meaning } of infrastructure.links) {
    if (meaning !== "guards") continue;
    const [guard, target] = byKey.get(from)!.type === "azure-nsg" ? [from, to] : [to, from];
    guarded.set(guard, [...(guarded.get(guard) ?? []), target]);
  }
  const lanes = LANE * (guarded.size + 1);

  /**
   * Stands the guards at the left of a Platform, each level with the first thing it guards and as near the networks as
   * there is room, and moves what is stacked there to the right of them.
   */
  const placeGuards = (platform: ImportedNode, guards: readonly ImportedNode[], stacked: Rect[]): void => {
    const top = depthOf(platform.key)!;
    const level = guards.map((node) => {
      layOut(node);
      const downs = (guarded.get(node.key) ?? []).flatMap((one) => depthOf(one) ?? []);
      return { node, y: downs.length ? Math.max(PAD, Math.min(...downs) - top) : undefined };
    });
    // How far each is from the networks, leftwards. Those level with nothing go last, down the nearest column.
    const columns: Rect[] = [];
    const found = level
      .sort((a, b) => (a.y ?? Infinity) - (b.y ?? Infinity))
      .map(({ node, y: wanted }) => {
        const size = sizeOf(node);
        let y = wanted ?? PAD;
        let x = 0;
        if (wanted !== undefined) x = clear(columns, { x, y, ...size });
        else while (columns.some((one) => one.x === 0 && y < one.y + one.depth && one.y < y + size.depth)) y += GAP;
        columns.push({ x, y, width: size.width, depth: size.depth + LISTED });
        return { node, x, y };
      });
    const width = Math.max(0, ...columns.map((one) => one.x + one.width));
    const aside = width ? width + Math.max(GAP, lanes) : lanes;
    for (const [index, rect] of stacked.entries()) stacked[index] = { ...rect, x: rect.x + aside };
    for (const [key, spot] of spots)
      if (byKey.get(key)!.parent === platform.key) spots.set(key, { x: spot.x + aside, y: spot.y });
    for (const one of found) stacked.push(put(one.node, PAD + width - one.x - sizeOf(one.node).width, one.y));
  };

  const layOut = (platform: ImportedNode): void => {
    // Its rules, in one list in the order they come.
    if (isGuard(platform)) {
      let y = PAD;
      const list = (children.get(platform.key) ?? []).map((node) => {
        const rect = put(node, PAD, y);
        y += rect.depth + LISTED;
        return rect;
      });
      resize(platform, list);
      return;
    }
    const all = children.get(platform.key) ?? [];
    const isNetwork = NETWORK.test(platform.type);
    const parts = isNetwork ? [] : all.filter((node) => node.partOf !== undefined);
    const guards = isNetwork ? [] : all.filter(isGuard);
    const others = all.filter((node) => !parts.includes(node) && !guards.includes(node));
    const isStacked = (node: ImportedNode) => isNetwork || PLATFORM.test(node.type) || node.type === "azure-vm";
    const stacked = others
      .filter(isStacked)
      .sort((a, b) => Number(b.type === "azure-vm") - Number(a.type === "azure-vm"));
    /** A resource group with nothing of its own to stack, holding Parts of what is elsewhere. */
    const isAside = (node: ImportedNode) => {
      const on = children.get(node.key) ?? [];
      return (
        node.type === "azure-resource-group" &&
        on.every((one) => one.partOf !== undefined || (!PLATFORM.test(one.type) && one.type !== "azure-vm")) &&
        on.some((one) => one.partOf !== undefined && !isOn(one.partOf, node.key))
      );
    };

    const placed: Rect[] = [];
    let y = PAD;
    let x = PAD;
    const stack = (nodes: readonly ImportedNode[]) => {
      for (const node of nodes) {
        spots.set(node.key, { x, y });
        if (PLATFORM.test(node.type)) layOut(node);
        placed.push(put(node, x, y));
        y += sizeOf(node).depth + GAP;
      }
    };
    stack(stacked.filter((one) => !isAside(one)));
    // Guards to the left of the networks, with room between for a lane each.
    const isGuarding = [...guarded.values()].some((targets) => targets.some((one) => isOn(one, platform.key)));
    if (guards.length || (platform.type === "azure-resource-group" && isGuarding))
      placeGuards(platform, guards, placed);

    // Each Part level with its owner, where that has been placed. The rest go in the rows with theirs.
    const beside = placed.length ? Math.max(...placed.map((one) => one.x + one.width)) + ASIDE : PAD;
    const top = depthOf(platform.key)!;
    const level = parts.flatMap((part) => {
      const owner = byKey.get(part.partOf!)!;
      const down = owner.parent === platform.key && !isStacked(owner) ? undefined : depthOf(owner.key);
      return down === undefined ? [] : [{ part, y: Math.max(PAD, down - top) }];
    });
    for (const { part, y } of level.sort((a, b) => a.y - b.y))
      placed.push(put(part, clear(placed, { x: beside, y, ...sizeOf(part) }), y));

    // Each in a row with its own Parts, by type.
    const left = parts.filter((part) => !spots.has(part.key));
    const loose = [
      ...others.filter((node) => !isStacked(node)),
      ...left.filter((part) => byKey.get(part.partOf!)?.parent !== platform.key),
    ];
    const rows = new Map<string, ImportedNode[]>();
    for (const node of loose) {
      const own = left.filter((part) => part.partOf === node.key);
      rows.set(kindOf(node), [...(rows.get(kindOf(node)) ?? []), node, ...own]);
    }
    y = placed.length ? Math.max(...placed.map((one) => one.y + one.depth)) + GAP : PAD;
    for (const [, row] of [...rows].sort(([a], [b]) => a.localeCompare(b))) {
      let x = PAD;
      for (const node of row) {
        placed.push(put(node, x, y));
        x += sizeOf(node).width + GAP;
      }
      y += Math.max(...row.map((node) => sizeOf(node).depth)) + GAP;
    }

    // Those aside, level with what their Parts belong to and as near to it as there is room.
    for (const node of stacked.filter(isAside)) {
      const downs = (children.get(node.key) ?? []).flatMap((part) => depthOf(part.partOf ?? "") ?? []);
      const y = downs.length ? Math.max(PAD, Math.min(...downs) - top - PAD) : PAD;
      spots.set(node.key, { x: PAD, y });
      layOut(node);
      placed.push(put(node, clear(placed, { x: PAD, y, ...sizeOf(node) }), y));
    }

    resize(platform, placed);
  };

  // Subscriptions stand side by side.
  let x = 0;
  for (const node of children.get(undefined) ?? []) {
    spots.set(node.key, { x, y: 0 });
    layOut(node);
    x += sizeOf(node).width + GAP;
  }

  const record = { ...written.record, nodes: { ...written.record.nodes } };
  for (const [key, spot] of spots) {
    const recorded = record.nodes[key]!;
    record.nodes[key] = { ...recorded, at: `${spot.x},${spot.y}` };
    const line = lines.find((one) => one.kind === "node" && one.id === recorded.id);
    if (line?.kind !== "node") continue;
    unplace(line);
    line.attributes = [line.attributes, `at: ${spot.x},${spot.y}`].filter(Boolean).join(", ");
  }
  await routeTrunks(lines, infrastructure, record);
  await routeGuards(lines, infrastructure, record);
  return { ...written, source: lines.map(writeLine).join("\n"), record };
};
