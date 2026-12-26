/** Things with no Links stand in a grid. The results are invented. */
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { editSource, type MarinerMap, parse } from "mariner-js";
import { afterEach, beforeEach, expect, test } from "vitest";
import { azureCommands, type Diagram, importAzure } from "../src/index.ts";

const SUB = "cccccccc-0000-0000-0000-000000000003";
const group = (name: string) => `/subscriptions/${SUB}/resourceGroups/${name}`;
const row = (type: string, name: string, more: object = {}, rg = "rg-shop") => ({
  id: `${group(rg)}/providers/Microsoft.${type}/${name}`,
  name,
  type: `microsoft.${type.toLowerCase()}`,
  resourceGroup: rg,
  subscriptionId: SUB,
  ...more,
});
const names = (stem: string, count: number) => Array.from({ length: count }, (_, at) => `${stem}-${at}`);
const storage = (name: string, rg?: string) => row("Storage/storageAccounts", name, {}, rg);

/** Big groups of unlinked things, several levels deep, each beside one to three linked ones. */
const estate = () => {
  const vnetId = row("Network/virtualNetworks", "net", {}, "rg-net").id;
  const inside = (subnet: string) => ({ properties: { subnet: { id: `${vnetId}/subnets/${subnet}` } } });
  const machines = [...names("vm", 55).map((name) => [name, "web"]), ...names("job", 7).map((name) => [name, "data"])];
  const groups = ["rg-shop", "rg-net", "rg-data", ...names("rg-small", 6)];
  return {
    subscriptions: [{ id: SUB, name: "Shop" }],
    "resource-groups": groups.map((name) => ({ id: group(name), name, subscriptionId: SUB })),
    "virtual-networks": [
      row(
        "Network/virtualNetworks",
        "net",
        { subnets: ["web", "data", ...names("spare", 8)].map((name) => ({ name, properties: {} })) },
        "rg-net",
      ),
    ],
    "network-interfaces": machines.map(([name, subnet]) =>
      row("Network/networkInterfaces", `nic-${name}`, { ipConfigurations: [inside(subnet!)] }),
    ),
    "virtual-machines": machines.map(([name]) =>
      row("Compute/virtualMachines", name!, {
        networkInterfaces: [{ id: row("Network/networkInterfaces", `nic-${name}`).id }],
      }),
    ),
    "storage-accounts": [
      ...names("store", 60).map((name) => storage(name)),
      ...names("lake", 12).map((name) => storage(name, "rg-data")),
      ...names("small", 6).map((name, at) => storage(name, `rg-small-${at}`)),
    ],
    // One machine writes to one store, so both, and what they stand on, are linked.
    "other-types": [row("Search/searchServices", "search", { ids: [storage("linked").id] }), storage("linked")],
  };
};

let at: string;
beforeEach(async () => {
  at = await mkdtemp(join(tmpdir(), "mariner-azure-grid-"));
});
afterEach(() => rm(at, { recursive: true }));

const azure = async (files: Record<string, unknown>, existing?: Diagram) => {
  const { plan, files: wanted } = azureCommands({});
  for (const file of wanted) {
    const data = files[file.slice(0, -5)] ?? [];
    await writeFile(join(at, file), JSON.stringify(file === "subscriptions.json" ? data : { data, skip_token: null }));
  }
  await writeFile(join(at, "plan.json"), plan);
  return importAzure(at, {}, existing);
};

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
const shape = ({ nodes }: MarinerMap, label: string) => {
  const { size } = nodes.find((node) => node.label === label)!;
  return Math.max(size.width, size.depth) / Math.min(size.width, size.depth);
};

test("unlinked things are in a roughly square grid, at every level, and nothing overlaps", async () => {
  const started = performance.now();
  const made = await azure(estate());
  expect(performance.now() - started).toBeLessThan(10_000);
  const map = await parse(made.source);
  expect(map.nodes.length).toBeGreaterThan(160);
  expect(map.links.length).toBeGreaterThan(0);
  expect(overlaps(map)).toEqual([]);
  for (const label of ["web", "data", "rg-data", "rg-shop", "rg-net", "net", "Shop"])
    expect(shape(map, label), label).toBeLessThan(2.5);
});

test("deleting something from the grid in Mariner leaves a diagram it can still read", async () => {
  const made = await azure(estate());
  const map = await parse(made.source);
  for (const label of ["store-0", "store-1", "lake-0", "vm-9"]) {
    const { id } = map.nodes.find((node) => node.label === label)!;
    await parse(editSource(made.source, map, { type: "delete", kind: "node", id }));
  }
});

test("an update moves nothing, even when what others are placed beside has gone", async () => {
  const files = estate();
  const made = await azure(files);
  // Where each thing is from the first thing on its Platform, which nothing places.
  const spots = async (source: string) => {
    const { nodes } = await parse(source);
    const at = new Map(nodes.map((node) => [node.label, node.position]));
    return (label: string, from: string) => [at.get(label)!.x - at.get(from)!.x, at.get(label)!.y - at.get(from)!.y];
  };
  const before = await spots(made.source);
  // The next along, the first of a row, and several in a row.
  const gone = new Set(["store-1", "store-2", "store-9", "store-16", "vm-8"]);
  const updated = await azure(
    {
      ...files,
      "storage-accounts": files["storage-accounts"].filter(({ name }) => !gone.has(name)),
      "virtual-machines": files["virtual-machines"].filter(({ name }) => !gone.has(name)),
    },
    made,
  );
  expect(updated.changes.removed).toHaveLength(gone.size);
  const after = await spots(updated.source);
  for (const { name } of files["storage-accounts"].slice(3, 60))
    if (!gone.has(name)) expect(after(name, "store-0"), name).toEqual(before(name, "store-0"));
  for (const name of ["vm-7", "vm-9", "vm-16", "vm-54"])
    expect(after(name, "vm-0"), name).toEqual(before(name, "vm-0"));
  expect((await azure(files, updated)).changes.removed).toEqual([]);
});

test("when the first of a grid goes, the rest keep their places beside each other", async () => {
  const files = estate();
  const made = await azure(files);
  const without = (list: { name: string }[]) => list.filter(({ name }) => name !== "store-0");
  const updated = await azure({ ...files, "storage-accounts": without(files["storage-accounts"]) }, made);
  const [before, after] = await Promise.all([parse(made.source), parse(updated.source)]);
  const offset = ({ nodes }: MarinerMap, label: string) => {
    const [a, b] = [label, "store-1"].map((one) => nodes.find((node) => node.label === one)!.position);
    return [a!.x - b!.x, a!.y - b!.y];
  };
  for (const name of ["store-2", "store-9", "store-30", "store-59"])
    expect(offset(after, name), name).toEqual(offset(before, name));
});
