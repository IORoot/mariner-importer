/**
 * Places everything in a new diagram with `at`. In each Platform, security groups stand on the left, each level with what it
 * guards, then the Platforms and VMs, each Part stands in its owner's row to the right of them, and everything else is in rows below,
 * one for each type. A resource group that only holds guards of what is in another, and Parts, stands left of them all.
 * A security group's rules are a list on it, but those `about` something stand in its row. Then routes the Links that
 * are to share a line.
 */
import { parse } from "mariner-js";
import { type Infrastructure, type ImportedLink, type ImportedNode, linkKey } from "../infrastructure.ts";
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
/** From one rule in a row to the next: the depth of one and `LISTED`. */
const PITCH = 12;
/**
 * How far below the top of what they are about the Links of its rules come in: the first straight across, and none at
 * the middle, where a guard's trunk does.
 */
// Mariner routes in whole units, so with more rules than lanes all that allow share one and all that deny another.
const LANES = [3, 4, 6, 7, 8, 9];
const SHARED = { allows: LANES[1]!, denies: LANES[4]! };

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

/** Where Mariner puts each thing and how big it makes it, by key. */
const boxesOf = async (lines: readonly Line[], record: ImportRecord) => {
  const boxes = new Map(
    (await parse(withoutLinks(lines.map(writeLine)))).nodes.map((node) => [
      node.id,
      { ...node.position, ...node.size },
    ]),
  );
  return (key: string) => boxes.get(record.nodes[key]!.id)!;
};

const linkLine = (lines: readonly Line[], record: ImportRecord, key: string): LinkLine =>
  lines.find((one): one is LinkLine => one.kind === "link" && one.id === record.links[key]!.id)!;

/** What stands on what, what guards what, and which rules are to stand in a row. */
const placingOf = ({ nodes, links }: Infrastructure) => {
  const byKey = new Map(nodes.map((node) => [node.key, node]));
  const children = new Map<string | undefined, ImportedNode[]>();
  for (const node of nodes) children.set(node.parent, [...(children.get(node.parent) ?? []), node]);
  const isOn = (key: string, platform: string): boolean => {
    for (let at = byKey.get(key)?.parent; at; at = byKey.get(at)?.parent) if (at === platform) return true;
    return false;
  };
  /** A security group, or anything else that holds rules without being part of where things are. */
  const isGuard = (node: ImportedNode) =>
    !PLATFORM.test(node.type) && (node.type === "azure-nsg" || children.has(node.key));

  /** What each security group is joined to: their lanes need room. */
  const guarded = new Map<string, string[]>();
  for (const { from, to, meaning } of links) {
    if (meaning !== "guards") continue;
    const [guard, target] = byKey.get(from)!.type === "azure-nsg" ? [from, to] : [to, from];
    guarded.set(guard, [...(guarded.get(guard) ?? []), target]);
  }
  /** What a guard is to stand level with. A firewall policy's Link says nothing of guarding. */
  const faces = ({ key, type }: ImportedNode): string[] =>
    type === "azure-firewall"
      ? links.flatMap(({ from, to }) => (from === key ? [to] : to === key ? [from] : []))
      : (guarded.get(key) ?? []);
  const isInNetwork = (key: string) => {
    for (let at: string | undefined = key; at; at = byKey.get(at)?.parent)
      if (NETWORK.test(byKey.get(at)!.type)) return true;
    return false;
  };
  /** Resource groups with nothing to stack, that guard what is in a network elsewhere. */
  const leftward = new Set(
    nodes.flatMap(({ key, type, parent }) => {
      const on = children.get(key) ?? [];
      const isLeftward =
        type === "azure-resource-group" &&
        on.every((one) => !PLATFORM.test(one.type) && one.type !== "azure-vm") &&
        on.some((one) => isGuard(one) && faces(one).some((target) => isOn(target, parent!) && isInNetwork(target)));
      return isLeftward ? [key] : [];
    }),
  );

  /**
   * The rules to stand in a row: those on a guard that shares a Platform with what they are about, or stands left of
   * it, in the order they come. One on a guard elsewhere stays in its list.
   */
  const inRow = new Map<string, ImportedNode[]>();
  for (const node of nodes) {
    if (node.about === undefined) continue;
    const home = byKey.get(node.parent!)!.parent!;
    if (isOn(node.about, home) || (leftward.has(home) && isOn(node.about, byKey.get(home)!.parent!)))
      inRow.set(node.about, [...(inRow.get(node.about) ?? []), node]);
  }
  const rows = new Map(
    [...inRow.values()].flatMap((rules) => rules.map((rule, slot) => [rule.key, { slot, of: rules.length }] as const)),
  );
  return { byKey, children, isOn, isGuard, guarded, faces, leftward, inRow, rows };
};

/**
 * A rule that names several things comes once for each. Those with no row to stand in would be the same rectangle over
 * and over in one list, so they are made one, joined to each. On an update, what the diagram has stays as it is.
 */
export const listedOnce = (infrastructure: Infrastructure, record?: ImportRecord): Infrastructure => {
  const { rows } = placingOf(infrastructure);
  const merged = new Map<string, string>();
  const nodes = new Map<string, ImportedNode>();
  for (const node of infrastructure.nodes) {
    const once = node.key.split(" @ ")[0]!;
    const isMerged =
      node.about !== undefined &&
      !record?.nodes[node.key] &&
      (record?.nodes[once] !== undefined || !rows.has(node.key));
    if (!isMerged) {
      nodes.set(node.key, node);
      continue;
    }
    const { about: _about, ...rest } = node;
    merged.set(node.key, once);
    nodes.set(once, { ...rest, key: once });
  }
  const links = infrastructure.links.map((link): ImportedLink => {
    const [from, to] = [merged.get(link.from) ?? link.from, merged.get(link.to) ?? link.to];
    return from === link.from && to === link.to ? link : { ...link, key: linkKey([from, to]), from, to };
  });
  return { ...infrastructure, nodes: [...nodes.values()], links };
};

/**
 * One trunk below each Node that has Parts level with it, with a fork up to each. A Part anywhere else, and the other
 * owners of a shared one, are left to Mariner, as a trunk there would cross what stands between.
 */
const routeTrunks = async (lines: Line[], { nodes, links }: Infrastructure, record: ImportRecord) => {
  const byKey = new Map(nodes.map((node) => [node.key, node]));
  const boxOf = await boxesOf(lines, record);
  const forks = new Map<string, { id: string; part: string; isFromPart: boolean }[]>();
  for (const { key, from, to, meaning } of links) {
    if (meaning !== "part") continue;
    const isFromPart = byKey.get(from)!.partOf === to;
    const [owner, part] = isFromPart ? [to, from] : [from, to];
    if (byKey.get(part)!.partOf !== owner || boxOf(part).y !== boxOf(owner).y) continue;
    // One to the left is beyond the guards, whose rules a trunk would run over.
    if (boxOf(part).x < boxOf(owner).x) continue;
    forks.set(owner, [...(forks.get(owner) ?? []), { id: key, part, isFromPart }]);
  }
  for (const [owner, own] of forks) {
    const row = [owner, ...own.map(({ part }) => part)].map(boxOf);
    const y = Math.max(...row.map((box) => box.y + box.depth)) + UNDER;
    // Where Mariner has a Link meet the middle of a side.
    const under = (key: string): Spot => ({ x: boxOf(key).x + Math.floor(boxOf(key).width / 2), y });
    for (const { id, part, isFromPart } of own) {
      const line = linkLine(lines, record, id);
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
  const boxOf = await boxesOf(lines, record);
  const solid = nodes.filter((node) => !PLATFORM.test(node.type) && record.nodes[node.key]?.at !== undefined);
  const trunks = new Map<string, { id: string; target: string; isFromTarget: boolean }[]>();
  for (const { key, from, to, meaning } of links) {
    if (meaning !== "guards") continue;
    const isFromTarget = byKey.get(from)!.type !== "azure-nsg";
    const [guard, target] = isFromTarget ? [to, from] : [from, to];
    const { type, parent } = byKey.get(target)!;
    // Anything else may have things to its left, so is left to Mariner.
    if (type !== "azure-vm" && type !== "azure-subnet" && byKey.get(parent ?? "")?.type !== "azure-subnet") continue;
    trunks.set(guard, [...(trunks.get(guard) ?? []), { id: key, target, isFromTarget }]);
  }
  const leftOf = (key: string) => networkLeft(byKey, boxOf, key);
  const corridors: number[] = [];
  const entered = new Set<string>();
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
      const line = linkLine(lines, record, id);
      const to = boxOf(target);
      // A second group comes in over the top, so that no two share the way in.
      // shortcut: a third shares the second's; give it another side if a thing ever has three.
      const isSecond = entered.has(target);
      entered.add(target);
      const y = isSecond ? to.y - LANE : to.y + Math.floor(to.depth / 2);
      const via = [
        ...(over === undefined
          ? [{ x: lane, y: mid.y }]
          : [
              { x: mid.x, y: over },
              { x: lane, y: over },
            ]),
        { x: lane, y },
        ...(isSecond ? [{ x: to.x + Math.floor(to.width / 2), y }] : []),
      ];
      const [first, last] = [over === undefined ? side : "top", isSecond ? "top" : "left"] as const;
      line.text = isFromTarget ? routed(line.text, last, first, via.reverse()) : routed(line.text, first, last, via);
    }
  }
};

/** The left of the outermost network a thing is in, or its own. */
const networkLeft = (byKey: ReadonlyMap<string, ImportedNode>, boxOf: (key: string) => Rect, key: string): number => {
  let found = key;
  for (let at = byKey.get(key)!.parent; at; at = byKey.get(at)!.parent)
    if (NETWORK.test(byKey.get(at)!.type)) found = at;
  return boxOf(found).x;
};

/**
 * Each rule in a row runs right, turns in the room left of the networks and comes in to the left of what it is about
 * on a lane of its own. The lower the rule, the further right it turns, so that none cross.
 */
const routeRules = async (
  lines: Line[],
  { nodes, links }: Infrastructure,
  record: ImportRecord,
  /** Where in its row each routed rule stands, and how many stand there. */
  rows: ReadonlyMap<string, { readonly slot: number; readonly of: number }>,
  /** The room the guards' trunks take. */
  trunks: number,
) => {
  const byKey = new Map(nodes.map((node) => [node.key, node]));
  const boxOf = await boxesOf(lines, record);
  for (const { key, from, to, meaning } of links) {
    if (meaning !== "allows" && meaning !== "denies") continue;
    const isFromRule = byKey.get(from)!.about === to;
    const [rule, target] = isFromRule ? [from, to] : [to, from];
    const row = rows.get(rule);
    if (!row || byKey.get(rule)!.about !== target) continue;
    const [box, end] = [boxOf(rule), boxOf(target)];
    const start = box.y + Math.floor(box.depth / 2);
    const lane = end.y + (row.of > LANES.length ? SHARED[meaning] : LANES[row.slot]!);
    const turn = networkLeft(byKey, boxOf, target) - trunks - LANE * (row.of - row.slot);
    const via = [
      ...(start === lane
        ? []
        : [
            { x: turn, y: start },
            { x: turn, y: lane },
          ]),
      { x: end.x - 1, y: lane },
    ];
    const line = linkLine(lines, record, key);
    line.text = isFromRule
      ? routed(line.text, "right", "left", via)
      : routed(line.text, "left", "right", via.reverse());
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
  const { byKey, children, isOn, isGuard, guarded, faces, leftward, inRow, rows } = placingOf(infrastructure);

  /** Where each is from the corner of what it stands on. */
  const spots = new Map<string, Spot>();
  const sizeOf = ({ key }: ImportedNode) => sizes.get(written.record.nodes[key]!.id)!;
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
  const put = (node: ImportedNode, x: number, y: number) => {
    spots.set(node.key, { x, y });
    return { key: node.key, x, y, ...sizeOf(node) };
  };

  const resize = (platform: ImportedNode, placed: readonly Rect[]): void => {
    if (placed.length)
      sizes.set(written.record.nodes[platform.key]!.id, {
        width: Math.max(...placed.map((one) => one.x + one.width)) + MARGIN,
        depth: Math.max(...placed.map((one) => one.y + one.depth)) + MARGIN,
      });
  };
  const trunks = LANE * (guarded.size + 1);
  /** How many of a guard's rules stand in rows. */
  const linked = (guard: ImportedNode) => (children.get(guard.key) ?? []).filter((one) => rows.has(one.key)).length;
  /** And of all the guards on a resource group. */
  const linkedIn = (platform: ImportedNode) =>
    (children.get(platform.key) ?? []).reduce((sum, one) => sum + linked(one), 0);
  const lanes = trunks + LANE * Math.max(0, ...[...rows.values()].map((row) => row.of));

  /** How far down the diagram a rule in a row stands. */
  const downOf = ({ key, about }: ImportedNode) => depthOf(about!)! + rows.get(key)!.slot * PITCH;
  /** How far down a guard is to start to be level with its first rule in a row, or else with what it guards. */
  const levelsOf = (guard: ImportedNode): number[] => {
    const own = (children.get(guard.key) ?? []).filter((one) => rows.has(one.key));
    return own.length ? own.map((one) => downOf(one) - PAD) : faces(guard).flatMap((one) => depthOf(one) ?? []);
  };

  /** Stands things at the left of a Platform, as far from what is there as `x` says, and moves that to the right. */
  const standLeft = (
    platform: ImportedNode,
    found: readonly { readonly node: ImportedNode; readonly x: number; readonly y: number }[],
    stacked: ReturnType<typeof put>[],
  ): void => {
    const width = Math.max(0, ...found.map((one) => one.x + sizeOf(one.node).width));
    const aside = width ? width + Math.max(GAP, lanes) : lanes;
    for (const [index, rect] of stacked.entries()) stacked[index] = { ...rect, x: rect.x + aside };
    for (const [key, spot] of spots)
      if (byKey.get(key)!.parent === platform.key) spots.set(key, { x: spot.x + aside, y: spot.y });
    for (const one of found) stacked.push(put(one.node, PAD + width - one.x - sizeOf(one.node).width, one.y));
  };

  /**
   * Stands the guards at the left of a Platform, each level with the first thing it guards and as near the networks as
   * there is room, and moves what is stacked there to the right of them.
   */
  const placeGuards = (
    platform: ImportedNode,
    guards: readonly ImportedNode[],
    stacked: ReturnType<typeof put>[],
  ): void => {
    const top = depthOf(platform.key)!;
    // The rows of the guards further left still, whose Links cross all of these.
    const beyond = nodes
      .filter((one) => rows.has(one.key) && isOn(one.about!, platform.key))
      .filter((one) => leftward.has(byKey.get(one.parent!)!.parent!))
      .map(downOf);
    // Those with most rules in rows first, so nearest the networks.
    const order = [...guards].sort((a, b) => linked(b) - linked(a));
    const level = order.map((node, index) => {
      const own = (children.get(node.key) ?? []).filter((one) => rows.has(one.key));
      const downs = levelsOf(node);
      const y = downs.length ? Math.max(PAD, Math.min(...downs) - top) : undefined;
      // The Links of the guards further off cross this one, so its list leaves their rows clear. One with no rules
      // in rows stands further in than any that has, if there is room.
      const crossing = order
        .slice(own.length ? index + 1 : 0)
        .flatMap((other) => (children.get(other.key) ?? []).filter((one) => rows.has(one.key)).map(downOf));
      layOutGuard(
        node,
        top + (y ?? PAD),
        own.map((one) => ({ node: one, y: downOf(one) })),
        [...crossing, ...beyond],
      );
      return { node, y, count: own.length };
    });
    // How far each is from the networks, leftwards. Those level with nothing go last, down the nearest column.
    const columns: Rect[] = [];
    /** Left of every column so far, where no rule's Link crosses. */
    let outside: number | undefined;
    const found = level
      .sort((a, b) => b.count - a.count || (a.y ?? Infinity) - (b.y ?? Infinity))
      .map(({ node, y: wanted }) => {
        const size = sizeOf(node);
        let y = wanted ?? PAD;
        let x = 0;
        if (wanted !== undefined) x = clear(columns, { x, y, ...size });
        else {
          x = outside ??= rows.size ? Math.max(0, ...columns.map((one) => one.x + one.width + GAP)) : 0;
          while (columns.some((one) => one.x === x && y < one.y + one.depth && one.y < y + size.depth)) y += GAP;
        }
        columns.push({ x, y, width: size.width, depth: size.depth + LISTED });
        return { node, x, y };
      });
    standLeft(platform, found, stacked);
  };

  /**
   * A guard's rules in one list in the order they come, but for those that stand in rows: a column of their own to
   * its right. `down` is how far down the diagram the guard is to stand.
   */
  const layOutGuard = (
    guard: ImportedNode,
    down = 0,
    inRows: readonly { readonly node: ImportedNode; readonly y: number }[] = [],
    crossing: readonly number[] = [],
  ): void => {
    let y = PAD;
    const list = (children.get(guard.key) ?? [])
      .filter((node) => !inRows.some((one) => one.node === node))
      .map((node) => {
        const { depth } = sizeOf(node);
        while (crossing.some((one) => one < down + y + depth && down + y < one + depth)) y += PITCH;
        const rect = put(node, PAD, y);
        y += depth + LISTED;
        return rect;
      });
    const x = list.length ? Math.max(...list.map((one) => one.x + one.width)) + GAP : PAD;
    resize(guard, [...list, ...inRows.map((one) => put(one.node, x, Math.max(PAD, one.y - down)))]);
  };

  const layOut = (platform: ImportedNode): void => {
    // A guard among the rows, with nothing to guard here.
    if (isGuard(platform)) {
      layOutGuard(platform);
      return;
    }
    const all = children.get(platform.key) ?? [];
    const isNetwork = NETWORK.test(platform.type);
    const parts = isNetwork ? [] : all.filter((node) => node.partOf !== undefined);
    const guards = isNetwork ? [] : all.filter(isGuard);
    const others = all.filter((node) => !parts.includes(node) && !guards.includes(node));
    const isStacked = (node: ImportedNode) => isNetwork || PLATFORM.test(node.type) || node.type === "azure-vm";
    const stacked = others
      .filter((node) => isStacked(node) && !leftward.has(node.key))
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

    const placed: ReturnType<typeof put>[] = [];
    let y = PAD;
    let x = PAD;
    const stack = (nodes: readonly ImportedNode[]) => {
      for (const node of nodes) {
        spots.set(node.key, { x, y });
        if (PLATFORM.test(node.type)) layOut(node);
        const rect = put(node, x, y);
        // Room for the rules about it.
        const depth = Math.max(rect.depth, (inRow.get(node.key)?.length ?? 0) * PITCH - LISTED);
        placed.push({ ...rect, depth });
        y += depth + GAP;
      }
    };
    stack(stacked.filter((one) => !isAside(one)));
    // Guards to the left of the networks, with room between for a lane each.
    const isGuarding = [...guarded.values()].some((targets) => targets.some((one) => isOn(one, platform.key)));
    if (guards.length || (platform.type === "azure-resource-group" && isGuarding))
      placeGuards(platform, guards, placed);
    const guardsPlaced = placed.length;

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
    // Left of the networks the Parts go outermost, so that no rule's Link runs over them.
    if (leftward.has(platform.key) && level.length) {
      const wide = Math.max(...placed.slice(guardsPlaced).map((one) => one.x + one.width)) - beside;
      for (const [index, rect] of placed.entries()) {
        const x = rect.x + (index < guardsPlaced ? wide + ASIDE : PAD - beside);
        placed[index] = { ...rect, x };
        spots.set(rect.key, { x, y: rect.y });
      }
    }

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

    // Those that guard from outside, level with their first row and nearest the networks if they have most.
    // shortcut: the Links of one further left cross the list of a nearer one where their rows meet.
    const columns: Rect[] = [];
    const found = others
      .filter((node) => leftward.has(node.key))
      .sort((a, b) => linkedIn(b) - linkedIn(a))
      .map((node) => {
        const downs = (children.get(node.key) ?? []).filter(isGuard).flatMap(levelsOf);
        const y = downs.length ? Math.max(PAD, Math.min(...downs) - top - PAD) : PAD;
        spots.set(node.key, { x: 0, y });
        layOut(node);
        const x = clear(columns, { x: 0, y, ...sizeOf(node) });
        columns.push({ x, y, ...sizeOf(node) });
        return { node, x, y };
      });
    if (found.length) standLeft(platform, found, placed);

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
  await routeRules(lines, infrastructure, record, rows, trunks);
  return { ...written, source: lines.map(writeLine).join("\n"), record };
};
