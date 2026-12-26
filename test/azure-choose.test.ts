/** Drawing part of a folder of Azure results. The results are invented. */
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { run } from "../src/cli.ts";
import { type AzureCommandOptions, azureCommands, importAzure } from "../src/index.ts";

const SUB = "cccccccc-0000-0000-0000-000000000003";
const OTHER = "dddddddd-0000-0000-0000-000000000004";
const row = (type: string, name: string, more: object = {}, rg = "rg-shop", sub = SUB) => ({
  id: `/subscriptions/${sub}/resourceGroups/${rg}/providers/Microsoft.${type}/${name}`,
  name,
  type: `microsoft.${type.toLowerCase()}`,
  resourceGroup: rg,
  subscriptionId: sub,
  ...more,
});
const vnetId = row("Network/virtualNetworks", "net", {}, "rg-net").id;
const inWeb = { properties: { subnet: { id: `${vnetId}/subnets/web` } } };
const card = row("Network/networkInterfaces", "nic-a", { ipConfigurations: [inWeb] });

const FILES: Record<string, unknown> = {
  subscriptions: [
    { id: SUB, name: "Shop" },
    { id: OTHER, name: "Lab" },
  ],
  "virtual-networks": [
    row("Network/virtualNetworks", "net", { subnets: [{ id: `${vnetId}/subnets/web`, name: "web" }] }, "rg-net"),
  ],
  "network-interfaces": [card],
  "virtual-machines": [row("Compute/virtualMachines", "vm-a", { networkInterfaces: [{ id: card.id }] })],
  "storage-accounts": [
    row("Storage/storageAccounts", "store"),
    row("Storage/storageAccounts", "lake", {}, "rg-data"),
    row("Storage/storageAccounts", "far", {}, "rg-lab", OTHER),
  ],
  "other-types": [row("Network/publicIPAddresses", "ip-a")],
  "chosen-types": [row("Network/publicIPAddresses", "ip-a")],
};

let at: string;
let said: string[];
beforeEach(async () => {
  at = await mkdtemp(join(tmpdir(), "mariner-azure-choose-"));
  said = [];
  vi.spyOn(console, "error").mockImplementation((text) => void said.push(text));
  await azure();
});
afterEach(async () => {
  vi.restoreAllMocks();
  await rm(at, { recursive: true });
});

const azure = async (options: AzureCommandOptions = {}) => {
  const { plan, files } = azureCommands(options);
  for (const file of files) {
    const data = FILES[file.slice(0, -5)] ?? [];
    await writeFile(join(at, file), JSON.stringify(file === "subscriptions.json" ? data : { data, skip_token: null }));
  }
  await writeFile(join(at, "plan.json"), plan);
};
const ALL = ["vm-a", "store", "lake", "far", "ip-a", "nic-a"];
const drawn = (source: string) => ALL.filter((name) => source.includes(`"${name}`));

test("types, resource groups and subscriptions narrow what is drawn from a folder", async () => {
  const vms = await importAzure(at, { types: ["vm"] });
  expect(drawn(vms.source)).toEqual(["vm-a"]);
  // What places it is still read.
  expect(vms.source).toMatch(/azure-subnet subnet-web "web" [^{\n]*\{\n *azure-vm /);
  expect(drawn((await importAzure(at, { resourceGroups: ["RG-Data"] })).source)).toEqual(["lake"]);
  const lab = await importAzure(at, { subscriptions: [OTHER.toUpperCase()] });
  expect(drawn(lab.source)).toEqual(["far"]);
  expect(lab.source).not.toContain('"Shop"');
  // Even with --all, what wasn't chosen isn't drawn.
  expect(drawn((await importAzure(at, { types: ["vm"], all: true })).source)).toEqual(["vm-a"]);
});

test("a fitting chosen by name is drawn, from a folder or from the commands", async () => {
  // The interface is a Part, so drawn with its VM; the address belongs to nothing.
  expect(drawn((await importAzure(at)).source)).not.toContain("ip-a");
  expect(drawn((await importAzure(at, { types: ["nic"] })).source)).toEqual(["nic-a"]);
  expect(drawn((await importAzure(at, { types: ["microsoft.network/publicIPAddresses"] })).source)).toEqual(["ip-a"]);
  await azure({ types: ["nic", "microsoft.network/publicipaddresses"] });
  expect(drawn((await importAzure(at)).source)).toEqual(expect.arrayContaining(["nic-a", "ip-a"]));
});

test("choosing fewer parts than last time removes, moves and relabels nothing", async () => {
  const made = await importAzure(at);
  for (const options of [{ types: ["vm"] }, { resourceGroups: ["rg-data"] }, { subscriptions: [OTHER] }]) {
    const again = await importAzure(at, options, made);
    expect(again.source).toBe(made.source);
    expect(again.record).toEqual(made.record);
    expect(again.changes).toMatchObject({ added: [], removed: [], changed: [], unread: [] });
  }
});

test.each([
  [{ types: ["vm", "redis"] }, /"redis".*microsoft.compute\/virtualmachines \(1\)/],
  [{ resourceGroups: ["rg-gone"] }, /"rg-gone".*rg-data \(1\)/],
  [{ subscriptions: ["nowhere"] }, /"nowhere".*Shop/],
  [{ types: ["vm"], resourceGroups: ["rg-data"] }, /together.*rg-shop/],
])("what matches nothing says what there is: %o", async (options, message) => {
  await expect(importAzure(at, options)).rejects.toThrow(message);
});

/** Runs the command as at a terminal where these lines are typed. */
const typed = async (lines: string, args: readonly string[] = []) => {
  const input = new PassThrough();
  const output = new PassThrough();
  let shown = "";
  output.on("data", (chunk) => (shown += chunk));
  input.end(lines);
  const live = join(at, "live.mariner");
  await run(["azure", at, "-o", live, "--force", ...args], { input, output });
  return { shown, source: await readFile(live, "utf8") };
};

test("at a terminal, types and resource groups are listed with counts, all ticked, to untick", async () => {
  const all = await typed("\n");
  expect(all.shown).toContain("[x] microsoft.storage/storageaccounts (3)");
  expect(all.shown).toContain("[x] rg-shop (2)");
  // Fittings that may not be drawn aren't listed.
  expect(all.shown).not.toContain("networkinterfaces");
  expect(drawn(all.source)).toEqual(["vm-a", "store", "lake", "far", "nic-a"]);
  const number = (text: string) => new RegExp(`(\\d+) \\[x\\] ${text} `).exec(all.shown)![1];
  const some = await typed(`${number("microsoft.compute/virtualmachines")} ${number("rg-data")}\n\n`);
  expect(some.shown).toContain("[ ] rg-data (1)");
  expect(drawn(some.source)).toEqual(["store", "far"]);
});

test("nothing is asked with options or without a terminal, and leaving the list draws nothing", async () => {
  expect((await typed("", ["--types", "vm"])).shown).toBe("");
  await run(["azure", at, "-o", join(at, "ci.mariner")]);
  expect(drawn(await readFile(join(at, "ci.mariner"), "utf8"))).toEqual(["vm-a", "store", "lake", "far", "nic-a"]);
  await expect(typed("")).rejects.toThrow("nothing was drawn");
});
