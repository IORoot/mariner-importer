/** Allow and deny Links between security group rules and the VMs they name. The results are invented. */
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type MarinerMap, parse } from "mariner-js";
import { afterEach, beforeEach, expect, test } from "vitest";
import { azureCommands, type Diagram, importAzure } from "../src/index.ts";

const SUB = "cccccccc-0000-0000-0000-000000000003";
/** The resource group of each thing that isn't in `rg`, by its name. */
let homes: Readonly<Record<string, string>> = {};
const groupId = (name: string) => `/subscriptions/${SUB}/resourceGroups/${name}`;
const id = (type: string, name: string) => `${groupId(homes[name] ?? "rg")}/providers/Microsoft.${type}/${name}`;
const row = (type: string, name: string, more: object = {}) => ({
  id: id(type, name),
  name,
  type: `microsoft.${type.toLowerCase()}`,
  resourceGroup: homes[name] ?? "rg",
  subscriptionId: SUB,
  ...more,
});
const netId = (name: string) => id("Network/virtualNetworks", name);
const network = (name: string, peers: string[] = []) =>
  row("Network/virtualNetworks", name, {
    subnets: [{ id: `${netId(name)}/subnets/s`, name: "s" }],
    peerings: peers.map((peer) => ({ properties: { remoteVirtualNetwork: { id: netId(peer) } } })),
  });
/** A machine's name, its network, its address and the group on its interface. */
type Machine = readonly [name: string, net: string, address: string, nsg?: string];
const rule = (name: string, priority: number, more: object = {}) => ({
  name,
  properties: { priority, access: "Allow", direction: "Inbound", destinationPortRange: "22", ...more },
});
const into = (address: string, more: object = {}) => ({ destinationAddressPrefix: address, ...more });
const from = (address: string, more: object = {}) => ({ sourceAddressPrefix: address, ...more });

interface Estate {
  readonly nets: readonly (readonly [string, string[]?])[];
  readonly machines: readonly Machine[];
  readonly groups: Readonly<Record<string, readonly object[]>>;
  /** Each machine's public address, on its interface. */
  readonly publics?: Readonly<Record<string, string>>;
  readonly homes?: Readonly<Record<string, string>>;
}

let at: string;
beforeEach(async () => {
  homes = {};
  at = await mkdtemp(join(tmpdir(), "mariner-azure-rule-links-"));
});
afterEach(async () => {
  await rm(at, { recursive: true });
});

const azure = async (estate: Estate, existing?: Diagram) => {
  const { nets, machines, groups, publics = {} } = estate;
  homes = estate.homes ?? {};
  const files: Record<string, unknown[]> = {
    subscriptions: [{ id: SUB, name: "Shop" }],
    "resource-groups": [...new Set(["rg", ...Object.values(homes)])].map((name) => ({
      id: groupId(name),
      name,
      subscriptionId: SUB,
    })),
    "virtual-networks": nets.map(([name, peers]) => network(name, peers)),
    "virtual-machines": machines.map(([name]) =>
      row("Compute/virtualMachines", name, {
        networkInterfaces: [{ id: id("Network/networkInterfaces", `${name}-nic`) }],
      }),
    ),
    "network-interfaces": machines.map(([name, net, address]) =>
      row("Network/networkInterfaces", `${name}-nic`, {
        virtualMachine: id("Compute/virtualMachines", name),
        ipConfigurations: [
          {
            properties: {
              subnet: { id: `${netId(net)}/subnets/s` },
              privateIPAddress: address,
              ...(publics[name] && { publicIPAddress: { id: id("Network/publicIPAddresses", `${name}-ip`) } }),
            },
          },
        ],
      }),
    ),
    "network-security-groups": Object.entries(groups).map(([name, rules]) =>
      row("Network/networkSecurityGroups", name, {
        rules,
        networkInterfaces: machines
          .filter((one) => one[3] === name)
          .map(([vm]) => ({ id: id("Network/networkInterfaces", `${vm}-nic`) })),
      }),
    ),
    "public-ip-addresses": Object.entries(publics).map(([name, address]) => ({
      id: id("Network/publicIPAddresses", `${name}-ip`),
      address,
    })),
  };
  const { plan, files: wanted } = azureCommands({});
  for (const file of wanted) {
    const data = files[file.slice(0, -5)] ?? [];
    await writeFile(join(at, file), JSON.stringify(file === "subscriptions.json" ? data : { data, skip_token: null }));
  }
  await writeFile(join(at, "plan.json"), plan);
  return importAzure(at, {}, existing);
};

const nameOf = (label: string) => label.split("\n").at(-1)!.replace(/^\d+ /, "");
/** Each rule Link as a sentence: which rule, which way the arrow points, and which machine. */
const ruled = async (source: string) => {
  const map = await parse(source);
  const node = (nodeId: string) => map.nodes.find((one) => one.id === nodeId)!;
  return map.links
    .filter((link) => link.color === "#16a34a" || link.color === "#dc2626")
    .map((link) => {
      const isToVm = node(link.from!).type === "azure-nsg-rule";
      const [rule, vm] = isToVm ? [link.from!, link.to!] : [link.to!, link.from!];
      const colour = link.color === "#16a34a" ? "allow" : "deny";
      return `${nameOf(node(rule).label!)} ${isToVm ? "->" : "<-"} ${node(vm).label!.split("\n")[0]} ${colour}`;
    })
    .sort();
};

const ONE: Estate = {
  nets: [["net"]],
  machines: [
    ["web", "net", "10.0.0.4", "nsg"],
    ["db", "net", "10.0.0.5"],
  ],
  groups: {
    nsg: [
      rule("ssh-in", 100, into("10.0.0.4")),
      rule("to-db", 110, { ...into("10.0.0.5/32"), ...from("10.0.0.4"), direction: "Outbound", access: "Deny" }),
      rule("several", 120, { destinationAddressPrefixes: ["10.0.0.4", "192.0.2.0/24"] }),
      // Not guarded by this group.
      rule("to-unguarded", 130, into("10.0.0.5")),
    ],
  },
};

test("a rule is joined to the VM it names: green or red, the arrow into the destination", async () => {
  const made = await azure(ONE);
  expect(await ruled(made.source)).toEqual([
    "several -> web allow",
    "ssh-in -> web allow",
    "to-db -> db deny",
    "to-db <- web deny",
  ]);
  const rules = made.source.split("\n").filter((line) => /-->.*#(16a34a|dc2626)/.test(line));
  expect(rules).toHaveLength(4);
  for (const line of rules) expect(line).toContain("traffic: none");
});

test("ranges, service tags and application security groups give no Link", async () => {
  const made = await azure({
    ...ONE,
    groups: {
      nsg: [
        rule("range", 100, into("10.0.0.0/24")),
        rule("tag", 110, into("VirtualNetwork")),
        rule("any", 120, into("*")),
        rule("members", 130, { destinationApplicationSecurityGroups: [{ id: id("Network/x", "asg") }] }),
        rule("span", 140, into("10.0.0.4-10.0.0.5")),
      ],
    },
  });
  expect(await ruled(made.source)).toEqual([]);
});

test("the other side of a rule only matches its own network or a peer", async () => {
  const groups = { nsg: [rule("in", 100, { ...into("10.0.0.4"), ...from("10.9.0.4") })] };
  const machines: Machine[] = [
    ["web", "a", "10.0.0.4", "nsg"],
    ["near", "b", "10.9.0.4"],
    ["far", "c", "10.9.0.4"],
    // The same address as the guarded one, which the group doesn't guard.
    ["twin", "c", "10.0.0.4"],
  ];
  const alone = await azure({ nets: [["a"], ["b"], ["c"]], machines, groups });
  expect(await ruled(alone.source)).toEqual(["in -> web allow"]);
  const peered = await azure({ nets: [["a", ["b"]], ["b", ["a"]], ["c"]], machines, groups });
  expect(await ruled(peered.source)).toEqual(["in -> web allow", "in <- near allow"]);
});

test("a rule that names a public address is joined to its VM, in any network", async () => {
  const made = await azure({
    nets: [["a"], ["b"]],
    machines: [
      ["web", "a", "10.0.0.4", "nsg"],
      // Not a peer of the guarded network: a public address means the same everywhere.
      ["far", "b", "10.0.0.4"],
    ],
    publics: { web: "203.0.113.10", far: "198.51.100.20" },
    groups: {
      nsg: [
        rule("in", 100, { ...into("203.0.113.10/32"), ...from("198.51.100.20") }),
        // Not guarded by this group.
        rule("to-unguarded", 110, into("198.51.100.20")),
      ],
    },
  });
  expect(await ruled(made.source)).toEqual(["in -> web allow", "in <- far allow"]);
  expect(made.source).not.toMatch(/203\.0\.113|198\.51\.100/);
});

test("the command for public addresses only reads them, and only where there are rules to join", () => {
  const { script, files } = azureCommands({ types: ["nsg"] });
  expect(files).toContain("public-ip-addresses.json");
  expect(script).toMatch(
    /\n# Reads [^\n]*public IP[^\n]*\n# Used to [^\n]*\naz graph query [^']*'[^']*project id, address = properties\.ipAddress\n[^']*' [^\n]*> public-ip-addresses\.json\n/,
  );
  expect(azureCommands({ types: ["vm"] }).files).not.toContain("public-ip-addresses.json");
});

test("results from before public addresses were asked for still import", async () => {
  await azure(ONE);
  const old = JSON.parse(azureCommands({}).plan) as { results: { file: string }[] };
  old.results = old.results.filter((one) => one.file !== "public-ip-addresses.json");
  await writeFile(join(at, "plan.json"), JSON.stringify(old));
  await rm(join(at, "public-ip-addresses.json"), { force: true });
  const made = await importAzure(at);
  expect(made.notes.warnings).toEqual([]);
  expect(await ruled(made.source)).toContain("ssh-in -> web allow");
});

test("an update swaps the colour when a rule changes from allow to deny", async () => {
  const made = await azure(ONE);
  expect(made.source).toContain("via:");
  const next = (access: string): Estate => ({
    ...ONE,
    groups: { nsg: [rule("ssh-in", 100, { ...into("10.0.0.4"), access })] },
  });
  const first = await azure(next("Allow"), made);
  const updated = await azure(next("Deny"), first);
  expect(await ruled(updated.source)).toEqual(["ssh-in -> web deny"]);
  expect(updated.changes.changed).toHaveLength(2);
});

test("an update takes out every copy of a rule that has gone, and a copy it no longer names", async () => {
  const both = { ...rule("both", 100, { destinationAddressPrefixes: ["10.0.0.4", "10.0.0.5"] }) };
  const estate = (rules: object[]): Estate => ({
    nets: [["net"]],
    machines: [
      ["web", "net", "10.0.0.4", "nsg"],
      ["db", "net", "10.0.0.5", "nsg"],
    ],
    groups: { nsg: rules },
  });
  const made = await azure(estate([both, rule("keep", 200)]));
  expect(await ruled(made.source)).toEqual(["both -> db allow", "both -> web allow"]);
  const same = await azure(estate([both, rule("keep", 200)]), made);
  expect(same.source).toBe(made.source);

  const one = await azure(estate([rule("both", 100, into("10.0.0.4")), rule("keep", 200)]), made);
  expect(await ruled(one.source)).toEqual(["both -> web allow"]);
  expect(one.source.match(/100 both/g)).toHaveLength(1);

  const gone = await azure(estate([rule("keep", 200)]), made);
  expect(gone.source).not.toContain("100 both");
});

/** Four machines: a group with rules for three, another with two for one of them, and a third with a list only. */
const BUSY: Estate = {
  nets: [["net"]],
  machines: [
    ["vm-a", "net", "10.0.0.4", "nsg-few"],
    ["vm-b", "net", "10.0.0.5", "nsg-most"],
    ["vm-c", "net", "10.0.0.6", "nsg-most"],
    ["vm-d", "net", "10.0.0.7", "nsg-most"],
  ],
  groups: {
    "nsg-few": [
      rule("few-1", 100, into("10.0.0.4")),
      rule("few-2", 110, { ...into("10.0.0.4"), access: "Deny" }),
      // vm-c is only the other side of this one.
      rule("few-c", 120, { ...into("10.0.0.4"), ...from("10.0.0.6") }),
      rule("few-list", 4000, into("*")),
    ],
    "nsg-most": [
      ...["1", "2", "3", "4"].map((one) => rule(`b-${one}`, 100 + Number(one), into("10.0.0.5"))),
      rule("c-in", 200, into("10.0.0.6")),
      rule("d-out", 300, { ...from("10.0.0.7"), direction: "Outbound", access: "Deny" }),
      ...["1", "2", "3", "4", "5", "6"].map((one) => rule(`most-list-${one}`, 1000 + Number(one), into("*"))),
    ],
    "nsg-none": [rule("none-list", 100, into("*"))],
  },
};

const seen = async (source: string) => {
  const map = await parse(source);
  const get = (name: string) =>
    map.nodes.find((node) => nameOf(node.label!.replace(/^([^\n]+)\nVirtual.*$/, "$1")) === name)!;
  return { map, get };
};
type Box = MarinerMap["nodes"][number];
const middle = ({ position, size }: Box) => position.y + size.depth / 2;

test("a rule that names a VM stands in that VM's row, in a column of its group beside the list", async () => {
  const { map, get } = await seen((await azure(BUSY)).source);
  const rows = { "vm-a": ["few-1", "few-2"], "vm-b": ["b-1", "b-2", "b-3", "b-4"], "vm-d": ["d-out"] };
  const order = Object.keys(rows);
  for (const [vm, rules] of Object.entries(rows)) {
    const next = order[order.indexOf(vm) + 1];
    for (const name of rules) {
      expect(get(name).position.y, name).toBeGreaterThanOrEqual(get(vm).position.y);
      expect(middle(get(name)), name).toBeLessThan(next ? get(next).position.y : Infinity);
    }
    // The first is level with its machine.
    expect(get(rules[0]!).position.y, vm).toBe(get(vm).position.y);
  }
  // few-c names two machines, so stands in both rows.
  expect(map.nodes.filter((node) => node.label!.endsWith("120 few-c"))).toHaveLength(2);
  // The group with most is nearest the network and starts level with its first; its list is a column further off.
  for (const [group, first, list] of [
    ["nsg-most", "b-1", "most-list-1"],
    ["nsg-few", "few-1", "few-list"],
  ] as const) {
    expect(get(group).position.y, group).toBeLessThan(get(first).position.y);
    expect(get(first).position.y - get(group).position.y, group).toBe(6);
    expect(get(list).position.y, list).toBe(get(first).position.y);
    expect(get(list).position.x + get(list).size.width).toBeLessThan(get(first).position.x);
  }
  expect(get("nsg-few").position.x + get("nsg-few").size.width).toBeLessThan(get("nsg-most").position.x);
  expect(get("nsg-most").position.x + get("nsg-most").size.width).toBeLessThan(get("net").position.x);
  // A group that no Link starts from is out of the way of those that do.
  expect(get("nsg-none").position.x + get("nsg-none").size.width).toBeLessThan(get("nsg-few").position.x);
  const boxes = map.nodes;
  for (const a of boxes)
    for (const b of boxes)
      if (a !== b && a.parent === b.parent)
        expect(
          a.position.x + a.size.width <= b.position.x ||
            b.position.x + b.size.width <= a.position.x ||
            a.position.y + a.size.depth <= b.position.y ||
            b.position.y + b.size.depth <= a.position.y,
          `${a.label} and ${b.label}`,
        ).toBe(true);
});

test("each rule Link runs in from the left of its VM on a lane of its own, over no other rule", async () => {
  const { map } = await seen((await azure(BUSY)).source);
  const links = map.links.filter((link) => link.color === "#16a34a" || link.color === "#dc2626");
  expect(links).toHaveLength(10);
  const lanes = new Set<string>();
  const uprights = new Map<string, number>();
  for (const link of links) {
    const isToVm = map.nodes.find((node) => node.id === link.from)!.type === "azure-nsg-rule";
    const path = (isToVm ? link.path : [...link.path].reverse()).filter(
      (at, i, all) => !i || at.x !== all[i - 1]!.x || at.y !== all[i - 1]!.y,
    );
    const [rule, vm] = [isToVm ? link.from! : link.to!, isToVm ? link.to! : link.from!].map(
      (id) => map.nodes.find((node) => node.id === id)!,
    );
    const end = path.at(-1)!;
    expect(end.x).toBe(vm!.position.x);
    // The last long stretch before the machine is this Link's own.
    const lane = path.findLast((at, i) => i && at.y === path[i - 1]!.y && at.x - path[i - 1]!.x > 1)!;
    lanes.add(`${vm!.id} ${lane.y}`);
    for (const [i, at] of path.entries()) {
      const before = path[i - 1];
      if (!before) continue;
      if (before.x === at.x && Math.abs(before.y - at.y) > 5) uprights.set(`${vm!.id} ${rule!.id}`, at.x);
      for (const other of map.nodes) {
        if (other === rule || other === vm || other.type !== "rectangle") continue;
        const isOver =
          Math.min(before.x, at.x) < other.position.x + other.size.width &&
          Math.max(before.x, at.x) > other.position.x &&
          Math.min(before.y, at.y) < other.position.y + other.size.depth &&
          Math.max(before.y, at.y) > other.position.y;
        expect(isOver, `${rule!.id} over ${other.id}`).toBe(false);
      }
    }
  }
  expect(lanes.size).toBe(10);
  expect(new Set(uprights.values()).size).toBeGreaterThan(1);
});

test("an update that changes a routed rule Link keeps its route", async () => {
  const made = await azure(BUSY);
  const line = (source: string) => source.split("\n").find((one) => /-->.*link-rule-nsg-most-c-in/.test(one))!;
  expect(line(made.source)).toContain("via:");
  const groups = { ...BUSY.groups, "nsg-most": [rule("c-in", 200, { ...into("10.0.0.6"), access: "Deny" })] };
  const updated = await azure({ ...BUSY, groups }, made);
  expect(line(updated.source)).toBe(line(made.source).replace("#16a34a", "#dc2626"));
});

const isRuleLink = (link: MarinerMap["links"][number]) => link.color === "#16a34a" || link.color === "#dc2626";
/** Whether two routes run over each other for more than the step into a side. */
const shares = (a: MarinerMap["links"][number], b: MarinerMap["links"][number]) =>
  a.path.slice(1).some((end, i) => {
    const start = a.path[i]!;
    return b.path.slice(1).some((to, j) => {
      const from = b.path[j]!;
      return (["x", "y"] as const).some((along) => {
        const across = along === "x" ? "y" : "x";
        const isLevel = [end, from, to].every((one) => one[across] === start[across]);
        const low = Math.max(Math.min(start[along], end[along]), Math.min(from[along], to[along]));
        const high = Math.min(Math.max(start[along], end[along]), Math.max(from[along], to[along]));
        return isLevel && high - low > 1;
      });
    });
  });

test("a group and its VM in one resource group, and the network in another: rules in rows, left of it", async () => {
  const made = await azure({ ...ONE, homes: { net: "net" } });
  const { map, get } = await seen(made.source);
  expect(await ruled(made.source)).toHaveLength(4);
  expect(get("ssh-in").position.y).toBe(get("web").position.y);
  expect(get("nsg").position.x + get("nsg").size.width).toBeLessThan(get("net").position.x);
  const routed = made.source.split("\n").filter((line) => /-->.*via: .*#(16a34a|dc2626)/.test(line));
  expect(routed).toHaveLength(4);
  // The Parts are outermost, level with their machine.
  for (const vm of ["web", "db"]) {
    const nic = map.nodes.find((node) => node.label!.startsWith(`${vm}-nic`))!;
    expect(nic.position.y, vm).toBe(get(vm).position.y);
    expect(nic.position.x + nic.size.width).toBeLessThan(get("nsg").position.x);
  }
  // No Link, to a rule or to a Part, runs over a thing that isn't an end of it.
  for (const { from, to, path } of map.links)
    for (const [i, end] of path.slice(1).entries()) {
      const start = path[i]!;
      for (const node of map.nodes) {
        if (
          node.id === from ||
          node.id === to ||
          /^azure-(subscription|resource-group|vnet|subnet|nsg)$/.test(node.type)
        )
          continue;
        const isOver =
          Math.min(start.x, end.x) < node.position.x + node.size.width &&
          Math.max(start.x, end.x) > node.position.x &&
          Math.min(start.y, end.y) < node.position.y + node.size.depth &&
          Math.max(start.y, end.y) > node.position.y;
        expect(isOver, `${from} to ${to} over ${node.id}`).toBe(false);
      }
    }
  for (const a of map.nodes)
    for (const b of map.nodes)
      if (a !== b && a.parent === b.parent)
        expect(
          a.position.x + a.size.width <= b.position.x ||
            b.position.x + b.size.width <= a.position.x ||
            a.position.y + a.size.depth <= b.position.y ||
            b.position.y + b.size.depth <= a.position.y,
          `${a.label} and ${b.label}`,
        ).toBe(true);
});

test("a rule naming several VMs on a group that has no rows stands once, joined to each", async () => {
  const estate: Estate = {
    // The group's resource group has a network of its own, so the group doesn't stand beside this one.
    nets: [["net"], ["hub-net"]],
    machines: [
      ["web", "net", "10.0.0.4", "nsg"],
      ["db", "net", "10.0.0.5", "nsg"],
    ],
    groups: { nsg: [rule("both", 100, { destinationAddressPrefixes: ["10.0.0.4", "10.0.0.5"] })] },
    homes: { nsg: "hub", "hub-net": "hub" },
  };
  const made = await azure(estate);
  expect(await ruled(made.source)).toEqual(["both -> db allow", "both -> web allow"]);
  expect(made.source.match(/100 both/g)).toHaveLength(1);
  expect((await azure(estate, made)).source).toBe(made.source);
});

test("with more than six rules on a VM, no allow Link runs over a deny one", async () => {
  const rules = Array.from({ length: 9 }, (_, i) =>
    rule(`r-${i}`, 100 + i, { ...into("10.0.0.4"), access: i % 2 ? "Deny" : "Allow" }),
  );
  const made = await azure({ nets: [["net"]], machines: [["web", "net", "10.0.0.4", "nsg"]], groups: { nsg: rules } });
  const links = (await parse(made.source)).links.filter(isRuleLink);
  expect(links).toHaveLength(9);
  for (const a of links)
    for (const b of links) if (a.color !== b.color) expect(shares(a, b), `${a.from} and ${b.from}`).toBe(false);
});
