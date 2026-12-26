/** Where things stand in a diagram drawn from Azure: as a reader would see it. The results are invented. */
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type MarinerMap, parse } from "mariner-js";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { run } from "../src/cli.ts";
import { azureCommands, type AzureOptions, type Diagram, importAzure } from "../src/index.ts";

const SUB = "cccccccc-0000-0000-0000-000000000003";
const group = (name: string) => `/subscriptions/${SUB}/resourceGroups/${name}`;
const row = (type: string, name: string, more: object = {}, rg = "rg-app") => ({
  id: `${group(rg)}/providers/Microsoft.${type}/${name}`,
  name: name.split("/").at(-1)!,
  type: `microsoft.${type.toLowerCase()}`,
  resourceGroup: rg,
  subscriptionId: SUB,
  ...more,
});
const vnetId = row("Network/virtualNetworks", "net", {}, "rg-net").id;
const inside = (subnet: string) => ({ subnet: { id: `${vnetId}/subnets/${subnet}` } });
const ref = (type: string, name: string, rg?: string) => ({ id: row(type, name, {}, rg).id });
const pip = (name: string, rg?: string) => row("Network/publicIPAddresses", name, {}, rg);

/** A machine with all its parts. */
const machine = (name: string, disksIn = "rg-app") => ({
  vm: row("Compute/virtualMachines", name, {
    networkInterfaces: [ref("Network/networkInterfaces", `${name}-nic`)],
    osDisk: ref("Compute/disks", `${name}-os`, disksIn).id,
    dataDisks: [{ managedDisk: ref("Compute/disks", `${name}-data`, disksIn) }],
  }),
  nic: row("Network/networkInterfaces", `${name}-nic`, {
    ipConfigurations: [
      { properties: { ...inside("web"), publicIPAddress: ref("Network/publicIPAddresses", `${name}-ip`) } },
    ],
    virtualMachine: ref("Compute/virtualMachines", name).id,
  }),
  disks: [row("Compute/disks", `${name}-os`, {}, disksIn), row("Compute/disks", `${name}-data`, {}, disksIn)],
  others: [
    pip(`${name}-ip`),
    {
      ...row("Compute/virtualMachines", `${name}/extensions/${name}-ext`),
      type: "microsoft.compute/virtualmachines/extensions",
    },
  ],
});

const estate = (names = ["vm-a", "vm-b", "vm-c"]) => {
  // The disks of the last are in a group of their own.
  const machines = names.map((name, at) => machine(name, at === names.length - 1 ? "rg-disks" : "rg-app"));
  return {
    subscriptions: [{ id: SUB, name: "Shop" }],
    "resource-groups": ["rg-app", "rg-net", "rg-disks"].map((name) => ({ id: group(name), name, subscriptionId: SUB })),
    "virtual-networks": [
      row(
        "Network/virtualNetworks",
        "net",
        {
          subnets: ["web", "gate"].map((name) => ({
            name,
            properties: { routeTable: ref("Network/routeTables", "routes", "rg-net") },
          })),
        },
        "rg-net",
      ),
    ],
    "virtual-machines": machines.map((one) => one.vm),
    "network-interfaces": machines.map((one) => one.nic),
    disks: [...machines.flatMap((one) => one.disks), row("Compute/disks", "spare-disk")],
    "application-gateways": [
      row(
        "Network/applicationGateways",
        "agw",
        {
          gatewayConfigurations: [{ properties: inside("gate") }],
          vaults: [],
          frontends: [{ properties: { publicIPAddress: ref("Network/publicIPAddresses", "agw-ip", "rg-net") } }],
        },
        "rg-net",
      ),
    ],
    "web-apps": [row("Web/sites", "app", { plan: ref("Web/serverfarms", "plan").id })],
    "storage-accounts": ["st-1", "st-2", "st-3"].map((name) => row("Storage/storageAccounts", name)),
    "key-vaults": ["kv-1", "kv-2"].map((name) => row("KeyVault/vaults", name)),
    "other-types": [
      ...machines.flatMap((one) => one.others),
      pip("agw-ip", "rg-net"),
      pip("loose-ip"),
      row("Web/serverfarms", "plan"),
      row("Network/routeTables", "routes", {}, "rg-net"),
      row("Network/routeTables", "unused-routes"),
    ],
  };
};

let at: string;
beforeEach(async () => {
  at = await mkdtemp(join(tmpdir(), "mariner-azure-layout-"));
});
afterEach(async () => {
  vi.restoreAllMocks();
  await rm(at, { recursive: true });
});

const write = async (files: Record<string, unknown>) => {
  const { plan, files: wanted } = azureCommands({});
  for (const file of wanted) {
    const data = files[file.slice(0, -5)] ?? [];
    await writeFile(join(at, file), JSON.stringify(file === "subscriptions.json" ? data : { data, skip_token: null }));
  }
  await writeFile(join(at, "plan.json"), plan);
};
const azure = async (files: Record<string, unknown>, existing?: Diagram, options: AzureOptions = {}) => {
  await write(files);
  return importAzure(at, options, existing);
};

type Box = MarinerMap["nodes"][number];
const overlaps = ({ nodes }: MarinerMap) =>
  nodes.flatMap((a, index) =>
    nodes
      .slice(index + 1)
      .filter(
        (b) =>
          a.parent === b.parent &&
          a.position.x < b.position.x + b.size.width &&
          b.position.x < a.position.x + a.size.width &&
          a.position.y < b.position.y + b.size.depth &&
          b.position.y < a.position.y + a.size.depth,
      )
      .map((b) => `${a.label} and ${b.label}`),
  );
const read = async (source: string) => {
  const map = await parse(source);
  const byName = new Map(map.nodes.map((node) => [node.label!.split("\n")[0]!, node]));
  const get = (name: string): Box => byName.get(name)!;
  return { map, get, on: (name: string) => map.nodes.find((node) => node.id === get(name).parent)?.label };
};
const right = (box: Box) => box.position.x + box.size.width;

test("each VM has a row of its own, with its parts in order, outside the network", async () => {
  const { source } = await azure(estate());
  const { map, get, on } = await read(source);
  expect(overlaps(map)).toEqual([]);
  const names = ["vm-a", "vm-b", "vm-c"];
  expect(new Set(names.map((name) => get(name).position.x)).size).toBe(1);
  expect(new Set(names.map((name) => get(name).position.y)).size).toBe(3);
  for (const name of names) {
    const [nic, ip, os, data, ext] = ["nic", "ip", "os", "data", "ext"].map((part) => `${name}-${part}`);
    // Disks in another group stand in it, so further off.
    const disks = name === "vm-c" ? "rg-disks" : "rg-app";
    const parts = disks === "rg-app" ? [nic!, ip!, os!, data!, ext!] : [nic!, ip!, ext!, os!, data!];
    for (const part of parts) expect(get(part).position.y, part).toBe(get(name).position.y);
    const across = parts.map((part) => get(part).position.x);
    expect(across).toEqual([...across].sort((a, b) => a - b));
    expect(across[0]).toBeGreaterThan(right(get("net")));
    // Each in its own resource group, though the network is in another.
    expect(on(`${name}-nic`)).toBe("rg-app");
    expect(on(os!)).toBe(disks);
    expect(map.links.filter((link) => link.from === get(name).id).map((link) => link.to)).toEqual(
      expect.arrayContaining(parts.map((part) => get(part).id)),
    );
  }
});

test("parts of other things stand by them, and fittings that belong to nothing are counted", async () => {
  const made = await azure(estate());
  const { get, on } = await read(made.source);
  expect(get("agw-ip").position.y).toBe(get("agw").position.y);
  expect(get("plan").position.y).toBe(get("app").position.y);
  expect(get("plan").position.x).toBeGreaterThan(right(get("app")));
  expect(on("routes")).toBe("rg-net");
  expect(made.source).not.toMatch(/loose-ip|unused-routes/);
  expect(made.notes.leftOut).toEqual(
    new Map([
      ["microsoft.network/publicipaddresses", 1],
      ["microsoft.network/routetables", 1],
    ]),
  );
  const all = await azure(estate(), undefined, { all: true });
  expect(all.source).toContain("loose-ip");
  expect(all.source).toContain("unused-routes");
  expect(overlaps((await read(all.source)).map)).toEqual([]);
});

type Path = MarinerMap["links"][number]["path"];
/** Where a route turns on the ground, with its ends: not where it only climbs off a Platform and goes on. */
const corners = (path: Path) =>
  path
    .map(({ x, y }) => [x, y] as const)
    .filter(([x, y], i, all) => i === 0 || x !== all[i - 1]![0] || y !== all[i - 1]![1])
    .filter(([x, y], i, all) => {
      const [before, after] = [all[i - 1], all[i + 1]];
      return !before || !after || !((before[0] === x && after[0] === x) || (before[1] === y && after[1] === y));
    });
/** Whether any stretch of a route runs over a thing that isn't one of its ends, or a Platform. */
const runsOver = ({ nodes, links }: MarinerMap) =>
  links.flatMap(({ from, to, path }) =>
    corners(path).flatMap(([x, y], i, all) => {
      if (!i) return [];
      const [a, b] = all[i - 1]!;
      return nodes
        .filter(
          (node) =>
            node.id !== from &&
            node.id !== to &&
            !/^azure-(subscription|resource-group|vnet|subnet)$/.test(node.type) &&
            Math.min(a, x) < node.position.x + node.size.width &&
            Math.max(a, x) > node.position.x &&
            Math.min(b, y) < node.position.y + node.size.depth &&
            Math.max(b, y) > node.position.y,
        )
        .map((node) => `${from} to ${to} over ${node.id}`);
    }),
  );

test("a VM's parts fork from one trunk below its row, in one colour", async () => {
  const { map, get } = await read((await azure(estate())).source);
  const parts = new Set<string>();
  const trunks = new Set<number>();
  const colours = new Set<string | undefined>();
  for (const name of ["vm-a", "vm-b", "vm-c"]) {
    const vm = get(name);
    const links = ["nic", "ip", "os", "data", "ext"].map((part) => {
      const { id } = get(`${name}-${part}`);
      parts.add(id);
      return map.links.find((link) => [link.from, link.to].includes(vm.id) && [link.from, link.to].includes(id))!;
    });
    // Each route read from the VM's end.
    const routes = links.map((link) => (link.from === vm.id ? corners(link.path) : corners(link.path).reverse()));
    // Down from the same place to the same depth, along it, and up to the part.
    const [start, turn] = routes[0]!;
    for (const route of routes) {
      expect(route.slice(0, 2)).toEqual([start, turn]);
      expect(route).toHaveLength(4);
      expect(route[2]![1]).toBe(turn![1]);
    }
    expect(turn![1]).toBeGreaterThan(vm.position.y + vm.size.depth);
    trunks.add(turn![1]);
    for (const link of links) colours.add(link.color);
  }
  expect(trunks.size).toBe(3);
  expect(colours.size).toBe(1);
  expect([...colours][0]).toBeDefined();
  expect(map.links.filter(({ from, to }) => parts.has(from!) && parts.has(to!))).toEqual([]);
  expect(runsOver(map)).toEqual([]);
});

test("an update leaves new Links to Mariner, in their colour", async () => {
  const made = await azure(estate());
  const updated = await azure(estate(["vm-0", "vm-a", "vm-b", "vm-c"]), made);
  const { map, get } = await read(updated.source);
  const added = map.links.filter((link) => link.from === get("vm-0").id);
  expect(added).toHaveLength(5);
  for (const link of added) {
    expect(link.via).toBeUndefined();
    expect(link.color).toBe(map.links.find((one) => one.from === get("vm-a").id)!.color);
  }
  const kept = (source: string) => source.split("\n").filter((line) => line.includes("via:"));
  expect(kept(updated.source)).toEqual(kept(made.source));
});

test("a route is dropped when a change of grouping moves an end of it", async () => {
  const made = await azure(estate());
  expect(made.source).toContain("via:");
  const updated = await azure(estate(), made, { groupBy: "resource-group" });
  const { map, get } = await read(updated.source);
  const moved = map.links.filter((link) => link.from === get("vm-a").id);
  expect(moved).not.toEqual([]);
  for (const link of moved) expect([link.via, link.fromSide]).toEqual([undefined, undefined]);
});

test("everything else is in a row for each type, the types in order, below the rest", async () => {
  const { get } = await read((await azure(estate())).source);
  const rows = [["app"], ["kv-1", "kv-2"], ["spare-disk"], ["st-1", "st-2", "st-3"]];
  const down = rows.map((names) => {
    const ys = new Set(names.map((name) => get(name).position.y));
    expect(ys.size, names.join()).toBe(1);
    return [...ys][0]!;
  });
  // app-service, key-vault, managed-disk, storage-account.
  expect(down).toEqual([...down].sort((a, b) => a - b));
  expect(new Set(down).size).toBe(4);
  expect(down[0]).toBeGreaterThan(get("vm-c").position.y);
});

test("an update moves nothing, and says how to have the diagram redrawn", async () => {
  const made = await azure(estate());
  const before = (await read(made.source)).map.nodes;
  const said: string[] = [];
  vi.spyOn(console, "error").mockImplementation((text) => void said.push(String(text)));
  const output = join(at, "live.mariner");
  await write(estate());
  await run(["azure", at, "-o", output]);
  await run(["azure", at, "-o", output]);
  expect(said.join("\n")).not.toContain("--force");
  await write(estate(["vm-0", "vm-a", "vm-b", "vm-c"]));
  await run(["azure", at, "-o", output]);
  expect(said.at(-2)).toMatch(/--force[^]*changed by hand/);

  const updated = await azure(estate(["vm-0", "vm-a", "vm-b", "vm-c"]), made);
  const after = new Map((await read(updated.source)).map.nodes.map((node) => [node.id, node.position]));
  const origin = new Map(before.map((node) => [node.id, node.position]));
  for (const { id, parent } of before) {
    const from = (spots: typeof after) => [
      spots.get(id)!.x - (parent ? spots.get(parent)!.x : 0),
      spots.get(id)!.y - (parent ? spots.get(parent)!.y : 0),
    ];
    expect(from(after), id).toEqual(from(origin));
  }
});

test("a diagram made with the old grid is still held in place", async () => {
  const files = { ...estate(), "other-types": [], "web-apps": [] };
  const made = await azure(files);
  // As the grid wrote it: each placed beside the one before.
  const source = made.source
    .replace(/(storage-account-st-1 "st-1" \[[^\]]*)at: [\d,]+/, "$1at: 6,200")
    .replace(/(storage-account-st-2 "st-2" \[[^\]]*)at: [\d,]+/, "$1right-of: storage-account-st-1, gap: 4")
    .replace(/(storage-account-st-3 "st-3" \[[^\]]*)at: [\d,]+/, "$1right-of: storage-account-st-2, gap: 4");
  const spot = async (text: string) => {
    const { get } = await read(text);
    return get("st-3").position.x - get("kv-1").position.x;
  };
  const gone = files["storage-accounts"].filter(({ name }) => name !== "st-2");
  const updated = await azure({ ...files, "storage-accounts": gone }, { ...made, source });
  expect(await spot(updated.source)).toBe(await spot(source));
});

/** Five machines in two subnets, a group on one subnet and a group on each of four interfaces. */
const guardedEstate = (rg: string) => {
  const names = ["vm-a", "vm-b", "vm-c", "vm-d", "vm-e"];
  const subnetOf = (at: number) => (at < 2 ? "web" : "data");
  const machines = names.map((name) => machine(name));
  const nsg = (name: string, more: object) =>
    row(
      "Network/networkSecurityGroups",
      name,
      { rules: [{ name: "allow-ssh", properties: { priority: 100, access: "Allow", direction: "Inbound" } }], ...more },
      rg,
    );
  return {
    ...estate([]),
    "virtual-networks": [
      row("Network/virtualNetworks", "net", { subnets: ["web", "data", "gate"].map((name) => ({ name })) }, "rg-net"),
    ],
    "virtual-machines": machines.map((one) => one.vm),
    "network-interfaces": machines.map((one, at) => ({
      ...one.nic,
      ipConfigurations: [{ properties: inside(subnetOf(at)) }],
    })),
    disks: machines.flatMap((one) => one.disks),
    "other-types": machines.flatMap((one) => one.others),
    "network-security-groups": [
      nsg("nsg-web", { subnets: [{ id: `${vnetId}/subnets/web` }] }),
      ...["a", "c", "d", "e"].map((one) =>
        nsg(`nsg-${one}`, { networkInterfaces: [ref("Network/networkInterfaces", `vm-${one}-nic`)] }),
      ),
    ],
  };
};
const GUARDS = [
  ["nsg-a", "vm-a"],
  ["nsg-c", "vm-c"],
  ["nsg-d", "vm-d"],
  ["nsg-e", "vm-e"],
  ["nsg-web", "vm-a"],
  ["nsg-web", "vm-b"],
];
const guarding = ({ map, get }: Awaited<ReturnType<typeof read>>) => {
  const nameOf = (id: string) => map.nodes.find((node) => node.id === id)!.label!.split("\n")[0]!;
  return map.links
    .filter((link) => [link.from, link.to].some((end) => nameOf(end!).startsWith("nsg-")))
    .map((link) => {
      const isForward = nameOf(link.from!).startsWith("nsg-");
      const route = isForward ? corners(link.path) : corners(link.path).reverse();
      const [group, to] = isForward ? [link.from!, link.to!] : [link.to!, link.from!];
      return { group: get(nameOf(group)), to: get(nameOf(to)), color: link.color, route };
    });
};
/** The `x` of each upright stretch of a group's routes, but for the one by the group itself. */
const trunksOf = (links: ReturnType<typeof guarding>) => {
  const trunks = new Map<string, Set<number>>();
  for (const { group, route } of links) {
    // The last upright before it turns in, or over the top.
    const at = route.findLastIndex((one, i) => i > 0 && one[0] === route[i - 1]![0] && one[0] < route.at(-1)![0]);
    const [from, to] = [route[at - 1]!, route[at]!];
    expect(from[0]).toBe(to[0]);
    trunks.set(group.id, (trunks.get(group.id) ?? new Set()).add(to[0]));
  }
  return [...trunks.values()].map((xs) => [...xs]);
};

test("each security group has a grey trunk of its own to the machines it guards", async () => {
  const seen = await read((await azure(guardedEstate("rg-net"))).source);
  const { map, get } = seen;
  const links = guarding(seen);
  const names = links.map(({ group, to }) => [group.label, to.label]);
  expect(names.sort()).toEqual(GUARDS);
  expect(new Set(links.map((link) => link.color)).size).toBe(1);
  const part = map.links.find((link) => link.from === get("vm-a").id && link.to === get("vm-a-nic").id)!;
  expect(links[0]!.color).toBeDefined();
  expect(links[0]!.color).not.toBe(part.color);
  const trunks = trunksOf(links);
  expect(trunks.map((xs) => xs.length)).toEqual([1, 1, 1, 1, 1]);
  expect(new Set(trunks.flat()).size).toBe(5);
  for (const [x] of trunks) expect(x).toBeLessThan(get("net").position.x);
  const machines = new Set(["a", "b", "c", "d", "e"].map((one) => get(`vm-${one}`).id));
  expect(map.links.filter(({ from, to }) => machines.has(from!) && machines.has(to!))).toEqual([]);
  expect(overlaps(map)).toEqual([]);
  expect(runsOver(map)).toEqual([]);
  // Level with the first it guards, and left of the network.
  for (const [group, vm] of GUARDS.slice(0, 5)) {
    expect(get(group!).position.y, group).toBe(get(vm!).position.y);
    expect(right(get(group!)), group).toBeLessThan(get("net").position.x);
  }
});

test("security groups in another resource group still have a trunk each", async () => {
  const seen = await read((await azure(guardedEstate("rg-guards"))).source);
  const links = guarding(seen);
  expect(links.map(({ group, to }) => [group.label, to.label]).sort()).toEqual(GUARDS);
  expect(new Set(trunksOf(links).flat()).size).toBe(5);
  expect(overlaps(seen.map)).toEqual([]);
});

test("a group on a subnet with no machine in it is joined to the subnet, from beside the network", async () => {
  const files = guardedEstate("rg-net");
  files["network-security-groups"] = [
    row("Network/networkSecurityGroups", "nsg-gate", { subnets: [{ id: `${vnetId}/subnets/gate` }] }, "rg-net"),
  ];
  const seen = await read((await azure(files)).source);
  expect(guarding(seen).map(({ group, to }) => [group.label, to.label])).toEqual([["nsg-gate", "gate"]]);
  expect(seen.on("nsg-gate")).toBe("rg-net");
  expect(right(seen.get("nsg-gate"))).toBeLessThan(seen.get("net").position.x);
});

test("two groups on one VM come into it on lanes of their own", async () => {
  const seen = await read((await azure(guardedEstate("rg-net"))).source);
  const [a, b] = guarding(seen).filter((link) => link.to.label === "vm-a");
  /** The stretch from the group's trunk to the VM. */
  const last = ({ route }: typeof a & object) => route.slice(-2);
  expect(last(a!)[1]).not.toEqual(last(b!)[1]);
  expect(last(a!)[0]![1]).not.toBe(last(b!)[0]![1]);
  expect(runsOver(seen.map)).toEqual([]);
});
