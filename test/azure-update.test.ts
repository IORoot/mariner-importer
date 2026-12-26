/** Importing Azure again: not read is never the same as gone. The results are invented. */
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { run } from "../src/cli.ts";
import {
  type AzureCommandOptions,
  azureCommands,
  type Diagram,
  importAzure,
  type ImportedLink,
  importInfrastructure,
  readAzure,
} from "../src/index.ts";

const SUB = "cccccccc-0000-0000-0000-000000000003";
const OTHER = "dddddddd-0000-0000-0000-000000000004";
const group = (name: string, sub = SUB) => `/subscriptions/${sub}/resourceGroups/${name}`;
const row = (type: string, name: string, more: object = {}, rg = "rg-shop", sub = SUB) => ({
  id: `${group(rg, sub)}/providers/Microsoft.${type}/${name}`,
  name,
  type: `microsoft.${type.toLowerCase()}`,
  resourceGroup: rg,
  subscriptionId: sub,
  ...more,
});
const groupRow = (name: string, sub = SUB) => ({ id: group(name, sub), name, subscriptionId: sub });

const vnetId = row("Network/virtualNetworks", "net", {}, "rg-net").id;
const subnet = (name: string) => ({ id: `${vnetId}/subnets/${name}`, name, properties: {} });
const vnet = (...names: string[]) => row("Network/virtualNetworks", "net", { subnets: names.map(subnet) }, "rg-net");
const nic = (name: string, inside: string) =>
  row("Network/networkInterfaces", name, {
    ipConfigurations: [{ properties: { subnet: { id: `${vnetId}/subnets/${inside}` } } }],
  });
const vm = (name: string, card: string) =>
  row("Compute/virtualMachines", name, {
    networkInterfaces: [{ id: row("Network/networkInterfaces", card).id }],
  });
const storage = (name: string, rg?: string, sub?: string) => row("Storage/storageAccounts", name, {}, rg, sub);

type Files = Record<string, unknown>;
const everything = (): Files => ({
  subscriptions: [{ id: SUB, name: "Shop" }],
  "resource-groups": [groupRow("rg-shop"), groupRow("rg-net"), groupRow("rg-data")],
  "virtual-networks": [vnet("web", "data")],
  "network-interfaces": [nic("nic-a", "web"), nic("nic-b", "data")],
  "virtual-machines": [vm("vm-a", "nic-a"), vm("vm-b", "nic-b")],
  "storage-accounts": [storage("store"), storage("lake", "rg-data")],
});

let at: string;
beforeEach(async () => {
  at = await mkdtemp(join(tmpdir(), "mariner-azure-update-"));
});
afterEach(async () => {
  vi.restoreAllMocks();
  await rm(at, { recursive: true });
});

/** Runs the commands, as it were: a file for each, unless it is skipped (`null`) or broken (a string). */
const azure = async (files: Files, options: AzureCommandOptions = {}) => {
  const { plan, files: names } = azureCommands(options);
  for (const file of names) {
    const path = join(at, file);
    const data = Object.hasOwn(files, file.slice(0, -5)) ? files[file.slice(0, -5)] : [];
    await rm(path, { force: true });
    if (data === null) continue;
    const whole = file === "subscriptions.json" ? data : { data, skip_token: null };
    await writeFile(path, typeof data === "string" ? data : JSON.stringify(whole));
  }
  await writeFile(join(at, "plan.json"), plan);
};
const first = async (files: Files = everything()) => {
  await azure(files);
  return importAzure(at);
};
const update = async (made: Diagram, files: Files, options: AzureCommandOptions = {}) => {
  await azure(files, options);
  return importAzure(at, {}, made);
};

test("importing the same again changes nothing, and keeps what the author did", async () => {
  const made = await first();
  const source = made.source
    .replace(/"store" \[at: [\d,]+\]/, '"Our files" [at: 3, 4]')
    .replace(/^ *storage-account storage-account-lake.*\n/m, "")
    .concat('rectangle mine "Mine"\n');
  const again = await update({ ...made, source }, everything());
  expect(again.source).toBe(source);
  expect(again.changes).toMatchObject({ added: [], removed: [], unread: [] });
});

test("what has really gone is removed and listed, and what is new is added", async () => {
  const made = await first();
  const files = everything();
  files["storage-accounts"] = [storage("store"), storage("new")];
  files["virtual-machines"] = [vm("vm-a", "nic-a")];
  files["virtual-networks"] = [vnet("web")];
  files["network-interfaces"] = [nic("nic-a", "web")];
  files["resource-groups"] = [groupRow("rg-shop"), groupRow("rg-net")];
  const { source, changes } = await update(made, files);
  expect([...changes.removed].sort()).toEqual([
    "data",
    "lake",
    // Its interface goes with it, and the Link between them.
    "nic-b Network interface",
    "rg-data",
    "vm-b",
    "vm-vm-b --- networkinterfaces-nic-b",
  ]);
  expect(changes.added).toEqual(["new"]);
  expect(source).not.toMatch(/lake|vm-b|rg-data/);
});

test.each([
  ["skipped", null],
  ["empty", ""],
  ["broken", "ERROR: not logged in"],
  ["cut short without a token", '{"data": [], "total_records": 9, "skip_token": null}'],
])("a command that was %s removes nothing", async (_, result) => {
  const made = await first();
  const files = { ...everything(), "virtual-machines": result, "storage-accounts": result };
  const { source, changes } = await update(made, files);
  expect(source).toBe(made.source);
  expect(changes.removed).toEqual([]);
  expect([...changes.unread].sort()).toEqual([
    "lake",
    "store",
    "vm-a",
    "vm-b",
    "vm-vm-a --- networkinterfaces-nic-a",
    "vm-vm-b --- networkinterfaces-nic-b",
  ]);
});

test("nothing moves when what places it isn't read, and no empty group comes of it", async () => {
  const made = await first();
  const { source, changes } = await update(made, { ...everything(), "network-interfaces": null });
  expect(source).toBe(made.source);
  expect(changes).toMatchObject({ added: [], removed: [], changed: [] });
  // Nor when the networks are lost too, or next time, when all is read again.
  const lost = await update(made, { ...everything(), "virtual-networks": "", "network-interfaces": "" });
  expect(lost.source).toBe(made.source);
  expect((await update(lost, everything())).source).toBe(made.source);
});

test("names that weren't read stay as they were", async () => {
  const made = await first();
  const { source } = await update(made, { ...everything(), subscriptions: null, "resource-groups": null });
  expect(source).toBe(made.source);
});

test("nothing moves in Azure's favour either, unless its Platform has gone", async () => {
  const made = await first();
  const moved = await update(made, {
    ...everything(),
    "network-interfaces": [nic("nic-a", "data"), nic("nic-b", "data")],
  });
  expect(moved.source).toBe(made.source);
  const gone = await update(moved, {
    ...everything(),
    "virtual-networks": [vnet("data")],
    "network-interfaces": [nic("nic-a", "data"), nic("nic-b", "data")],
  });
  expect(gone.changes.removed).toEqual(["web"]);
  expect(gone.source).toMatch(/azure-subnet subnet-data "data" [^{\n]*\{\n(?: *azure-vm .*\n){2}/);
});

test("a Platform that is replaced takes what stood on it", async () => {
  const made = await first();
  const cards = [nic("nic-a", "new"), nic("nic-b", "data")];
  const files = { ...everything(), "virtual-networks": [vnet("new", "data")], "network-interfaces": cards };
  const { source, changes } = await update(made, files);
  expect(changes.removed).toEqual(["web"]);
  expect(source).toMatch(/azure-subnet subnet-new "new" [^{\n]*\{\n *azure-vm vm-vm-a /);
});

test("fewer types remove nothing outside them", async () => {
  const made = await first();
  const files = { ...everything(), "virtual-machines": [vm("vm-a", "nic-a")], "storage-accounts": [] };
  const { changes } = await update(made, files, { types: ["vm"] });
  expect(changes.removed).toEqual(["vm-vm-b --- networkinterfaces-nic-b", "vm-b"]);
  expect([...changes.unread].sort()).toEqual(["lake", "store"]);
});

test("fewer resource groups remove nothing outside them", async () => {
  const made = await first();
  const files = {
    ...everything(),
    "resource-groups": [groupRow("rg-shop")],
    "virtual-networks": [],
    "virtual-networks-elsewhere": [vnet("web", "data")],
    "storage-accounts": [],
  };
  const { changes, source } = await update(made, files, { resourceGroups: ["RG-Shop"] });
  expect(changes.removed).toEqual(["store"]);
  expect(source).toContain("lake");
  expect(source).toContain("rg-data");
});

test("fewer subscriptions, or another login, remove nothing outside what they return", async () => {
  const files = everything();
  files["storage-accounts"] = [storage("store"), storage("far", "rg-far", OTHER)];
  const made = await first(files);
  const narrowed = await update(made, { ...files, "storage-accounts": [storage("store")] }, { subscriptions: [SUB] });
  expect(narrowed.source).toBe(made.source);
  // A login that sees none of it: every command finishes, and returns nothing.
  const elsewhere = await update(made, { subscriptions: [{ id: SUB, name: "Shop" }] });
  expect(elsewhere.source).toBe(made.source);
});

test("a group that still exists isn't emptied away, and one that is gone stays while anything in it does", async () => {
  const made = await first();
  const emptied = await update(made, { ...everything(), "storage-accounts": [storage("store")] });
  expect(emptied.changes.removed).toEqual(["lake"]);
  expect(emptied.source).toContain("rg-data");
  const files = { ...everything(), "resource-groups": [groupRow("rg-shop"), groupRow("rg-net")] };
  const held = await update(made, { ...files, "storage-accounts": null });
  expect(held.source).toBe(made.source);
});

test("what the author deleted stays deleted through an update that didn't read it", async () => {
  const made = await first();
  const source = made.source.replace(/^ *storage-account storage-account-lake.*\n/m, "");
  const unread = await update({ ...made, source }, { ...everything(), "storage-accounts": null });
  expect(unread.source).toBe(source);
  expect((await update(unread, everything())).source).toBe(source);
});

test("without the plan of what was asked for, nothing is removed", async () => {
  const made = await first();
  await azure({ ...everything(), "storage-accounts": [] });
  await rm(join(at, "plan.json"));
  const { source, notes } = await importAzure(at, {}, made);
  expect(source).toBe(made.source);
  expect(notes.warnings.join()).toContain("plan.json");
});

/** No Links are drawn from Azure yet, so these are added to what was read. */
const linked = async (files: Files, links: ImportedLink[], existing?: Diagram, options: AzureCommandOptions = {}) => {
  await azure(files, options);
  return importInfrastructure({ ...(await readAzure(at)), links }, existing);
};
const link: ImportedLink = {
  key: "a link",
  from: vm("vm-a", "nic-a").id.toLowerCase(),
  to: storage("store").id.toLowerCase(),
  operator: "-->",
  label: "writes",
};

test("a link goes only if everything that could give it was read", async () => {
  const made = await linked(everything(), [link]);
  for (const [files, options] of [
    [{ ...everything(), "cosmos-db": null }, {}],
    [everything(), { types: ["vm", "storage-account"] }],
    [everything(), { subscriptions: [SUB] }],
    [everything(), { resourceGroups: ["rg-shop", "rg-net"] }],
  ] as const) {
    const kept = await linked(files, [], made, options);
    expect(kept.source).toBe(made.source);
    expect(kept.record.links).toEqual(made.record.links);
    expect(kept.changes.unread).toHaveLength(1);
  }
  const gone = await linked(everything(), [], made);
  expect(gone.source).not.toContain("writes");
  expect(gone.changes.removed).toEqual(["vm-vm-a --> storage-account-store"]);
});

test("a link goes with an end that has gone, and comes back with it", async () => {
  const made = await linked(everything(), [link]);
  const files = { ...everything(), "virtual-machines": [vm("vm-b", "nic-b")], redis: null };
  const without = await linked(files, [], made);
  expect([...without.changes.removed].sort()).toEqual(["vm-a", "vm-vm-a --> storage-account-store"]);
  expect((await linked(everything(), [link], without)).source).toContain("writes");
});

test("a link's label isn't changed by an update that didn't read everything", async () => {
  const made = await linked(everything(), [link]);
  const { label: _, ...bare } = link;
  expect((await linked({ ...everything(), redis: null }, [bare], made)).source).toBe(made.source);
  expect((await linked(everything(), [bare], made)).source).not.toContain("writes");
});

test("--dry-run lists every removal, counts what wasn't read and writes nothing", async () => {
  const said: string[] = [];
  vi.spyOn(console, "error").mockImplementation((text) => void said.push(text));
  const output = join(at, "live.mariner");
  const many = Array.from({ length: 15 }, (_, at) => storage(`store-${at}`));
  await azure({ ...everything(), "storage-accounts": many });
  await run(["azure", at, "-o", output]);
  const before = await readFile(output, "utf8");
  await azure({ ...everything(), "storage-accounts": [], "virtual-machines": null });
  expect(await run(["azure", at, "-o", output, "--dry-run"])).toBe(0);
  expect(said.join("\n")).toContain("  store-14");
  expect(said.join("\n")).toContain("4 kept as they were, as they weren't read.");
  expect(await readFile(output, "utf8")).toBe(before);
});

test("results from before roles were asked for remove nothing", async () => {
  const files = {
    ...everything(),
    "web-apps": [row("Web/sites", "app", { principalId: "aaaaaaaa-1111-0000-0000-000000000001" })],
    "role-assignments": [
      { principalId: "aaaaaaaa-1111-0000-0000-000000000001", scope: storage("store").id, roleDefinitionId: "/r" },
    ],
  };
  await azure(files);
  const made = await importAzure(at, { allLinks: true });
  await azure(everything());
  const plan = JSON.parse(await readFile(join(at, "plan.json"), "utf8")) as { results: { file: string }[] };
  plan.results = plan.results.filter((one) => !one.file.startsWith("role-") && one.file !== "web-apps.json");
  await writeFile(join(at, "plan.json"), JSON.stringify(plan));
  expect((await importAzure(at, {}, made)).source).toBe(made.source);
});

const nsgId = row("Network/networkSecurityGroups", "guard").id;
const zone = row("Network/privateDnsZones", "shop.internal");
const zoneFiles = (): Files => ({
  ...everything(),
  dns: [
    zone,
    {
      ...row("Network/privateDnsZones", "shop.internal/virtualNetworkLinks/to-net"),
      id: `${zone.id}/virtualNetworkLinks/to-net`,
      type: "microsoft.network/privatednszones/virtualnetworklinks",
      ids: [vnetId],
    },
  ],
});
const guarded = (): Files => ({
  ...everything(),
  "network-interfaces": [
    { ...nic("nic-a", "web"), securityGroup: nsgId, virtualMachine: vm("vm-a", "nic-a").id },
    nic("nic-b", "data"),
  ],
  "network-security-groups": [
    row("Network/networkSecurityGroups", "guard", {
      networkInterfaces: [{ id: row("Network/networkInterfaces", "nic-a").id }],
    }),
  ],
});

test.each([
  ["a security group's, drawn with --all-links", guarded, { allLinks: true }],
  ["a security group's, drawn by picking it", guarded, { types: ["nsg", "vm"] }],
  ["a security group's, drawn with --all", guarded, { all: true }],
  ["a private DNS zone's", zoneFiles, { allLinks: true }],
])("a link that is still in Azure stays, whatever drew it: %s", async (_, files, options) => {
  await azure(files());
  const made = await importAzure(at, options);
  const source = made.source.replace(
    /^(\S+ (?:---|-->) \S+)( \[.*id: link-.*(?:guard|shop-internal).*)$/m,
    "$1 : mine$2",
  );
  expect(source).toContain(": mine");
  const again = await update({ ...made, source }, files());
  expect(again.source).toContain(": mine");
  expect(again.changes.removed).toEqual([]);
});

test("with --resource-group, a VM stands in its subnet though its interface is in another group", async () => {
  const card = (name: string, of?: string) => ({
    ...row("Network/networkInterfaces", name, {}, "rg-cards"),
    ipConfigurations: [{ properties: { subnet: { id: `${vnetId}/subnets/web` } } }],
    ...(of && { virtualMachine: of }),
  });
  const own = vm("vm-a", "unused");
  const files: Files = {
    subscriptions: [{ id: SUB, name: "Shop" }],
    "resource-groups": [groupRow("rg-shop")],
    "virtual-machines": [{ ...own, networkInterfaces: [{ id: card("card").id }] }],
    "virtual-networks-elsewhere": [vnet("web")],
    // Another group's VM has an interface too, which is none of this diagram's business.
    "network-interfaces-elsewhere": [card("card", own.id), card("other", vm("theirs", "other").id)],
  };
  const options = { resourceGroups: ["rg-shop"] };
  expect(azureCommands(options).script).toMatch(
    /\n\n# Reads [^\n]*\n# Only to place[^\n]*\naz graph query [^\n]*\n[^']*!in~ \("rg-shop"\)[^']*' [^\n]*> network-interfaces-elsewhere\.json\n/,
  );
  await azure(files, options);
  for (const all of [false, true]) {
    const { source, notes } = await importAzure(at, { all });
    expect(source).toMatch(/azure-subnet subnet-web "web" [^{\n]*\{\n *azure-vm vm-vm-a /);
    expect(source).not.toContain('"other"');
    expect([...notes.leftOut.keys()]).not.toContain("ids of things that weren't read");
  }
  // And through an update: what has gone from the other group goes, but not when its command was skipped.
  const made = await importAzure(at, { all: true });
  const skipped = await update(made, { ...files, "network-interfaces-elsewhere": null }, options);
  expect(skipped.changes.removed).toEqual([]);
  const gone = await update(made, { ...files, "network-interfaces-elsewhere": [] }, options);
  expect(gone.changes.removed).toContain("card Network interface");
});

test("interfaces in other groups are asked for only when something chosen needs them", () => {
  const files = (types: string[]) => azureCommands({ types, resourceGroups: ["rg-shop"] }).files;
  expect(files(["vm"])).toContain("network-interfaces-elsewhere.json");
  expect(files(["storage-account"])).not.toContain("network-interfaces-elsewhere.json");
  expect(azureCommands().files).not.toContain("network-interfaces-elsewhere.json");
});
