/** `--group-by resource-group`: what is owned by whom, not what is in which network. The results are invented. */
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parse } from "mariner-js";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { run } from "../src/cli.ts";
import { type AzureOptions, azureCommands, type Diagram, importAzure } from "../src/index.ts";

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
const vnetId = row("Network/virtualNetworks", "net", {}, "rg-net").id;
const subnetId = (name: string) => `${vnetId}/subnets/${name}`;
const wired = (subnet: string) => [{ properties: { subnet: { id: subnetId(subnet) } } }];

const estate = (): Record<string, unknown> => ({
  subscriptions: [{ id: SUB, name: "Shop" }],
  "resource-groups": ["rg-shop", "rg-net"].map((name) => ({ id: group(name), name, subscriptionId: SUB })),
  "virtual-networks": [
    row(
      "Network/virtualNetworks",
      "net",
      { subnets: ["web", "data"].map((name) => ({ id: subnetId(name), name, properties: {} })) },
      "rg-net",
    ),
  ],
  "network-interfaces": [row("Network/networkInterfaces", "nic-a", { ipConfigurations: wired("web") })],
  "virtual-machines": [
    row("Compute/virtualMachines", "vm-a", {
      networkInterfaces: [{ id: row("Network/networkInterfaces", "nic-a").id }],
    }),
  ],
  "network-security-groups": [row("Network/networkSecurityGroups", "nsg-web", { subnets: [{ id: subnetId("web") }] })],
  "private-endpoints": [row("Network/privateEndpoints", "endpoint", { subnet: subnetId("data") })],
  "storage-accounts": [row("Storage/storageAccounts", "store")],
});

let at: string;
beforeEach(async () => {
  at = await mkdtemp(join(tmpdir(), "mariner-azure-group-by-"));
});
afterEach(async () => {
  vi.restoreAllMocks();
  await rm(at, { recursive: true });
});

/** Runs the commands, as it were; a file of `null` was skipped. */
const azure = async (files: Record<string, unknown> = estate()) => {
  const { plan, files: wanted } = azureCommands({});
  for (const file of wanted) {
    const data = Object.hasOwn(files, file.slice(0, -5)) ? files[file.slice(0, -5)] : [];
    await rm(join(at, file), { force: true });
    if (data === null) continue;
    await writeFile(join(at, file), JSON.stringify(file === "subscriptions.json" ? data : { data, skip_token: null }));
  }
  await writeFile(join(at, "plan.json"), plan);
};
const draw = async (options: AzureOptions = {}, existing?: Diagram, files?: Record<string, unknown>) => {
  await azure(files);
  return importAzure(at, options, existing);
};
const byGroup = { groupBy: "resource-group" } as const;
const byNetwork = { groupBy: "network" } as const;

/** What each thing stands in, and which are joined, by label, once Mariner itself has read the diagram. */
const seen = async (source: string) => {
  const { nodes, links } = await parse(source);
  const label = new Map(nodes.map((node) => [node.id, node.label!.split("\n")[0]!]));
  return {
    standing: Object.fromEntries(nodes.map((node) => [label.get(node.id), label.get(node.parent ?? "") ?? ""])),
    joined: links.map((link) => [label.get(link.from ?? ""), label.get(link.to ?? "")].join(" to ")).sort(),
  };
};
const inNetworks = { "vm-a": "web", "nsg-web": "rg-shop", endpoint: "data", store: "rg-shop", web: "net" };
const inGroups = { "vm-a": "rg-shop", "nsg-web": "rg-shop", endpoint: "rg-shop", store: "rg-shop", web: "net" };
// The interface is a Part of the VM however things are grouped.
const part = "vm-a to nic-a";
const joins = ["endpoint to data", "nsg-web to vm-a", part, "vm-a to web"];

test("everything but subnets stands in its resource group, joined to its subnet", async () => {
  const { standing, joined } = await seen((await draw(byGroup)).source);
  expect(standing).toMatchObject(inGroups);
  expect(joined).toEqual(joins);
});

test("network is the default", async () => {
  const made = await draw();
  expect(await seen(made.source)).toMatchObject({ standing: inNetworks, joined: ["nsg-web to vm-a", part] });
  expect((await draw(byNetwork)).source).toBe(made.source);
});

test("an update without the option uses the choice the record remembers", async () => {
  const made = await draw(byGroup);
  const again = await draw({}, made);
  expect(again.source).toBe(made.source);
  expect(again.record).toEqual(made.record);
});

test.each([
  ["resource groups", byNetwork, byGroup, inGroups, joins],
  ["networks", byGroup, byNetwork, inNetworks, ["nsg-web to vm-a", part]],
])("changing to %s moves things to match, and keeps what the author did", async (_, from, to, standing, joined) => {
  const made = await draw(from);
  const source = made.source.replace('"store"', '"Our files"').concat('rectangle mine "Mine"\n');
  const changed = await draw(to, { ...made, source });
  const { store, ...rest } = standing;
  expect(await seen(changed.source)).toMatchObject({
    standing: { ...rest, "Our files": store, Mine: "" },
    joined,
  });
  expect(changed.source).toContain('"Our files"');
  expect(changed.changes.removed.filter((one) => !one.includes(" "))).toEqual([]);
  expect((await draw({}, changed)).source).toBe(changed.source);
});

test("changing back and forth keeps a deleted link deleted", async () => {
  const made = await draw(byGroup);
  const source = made.source.replace(/^.*vm-vm-a --- subnet-web.*\n/m, "");
  const network = await draw(byNetwork, { ...made, source });
  const back = await draw(byGroup, network);
  expect((await seen(back.source)).joined).toEqual(joins.filter((one) => one !== "vm-a to web"));
});

test("what the author put somewhere else, or placed by hand, stays there", async () => {
  const made = await draw();
  const line = /^ *azure-vm vm-vm-a .*\n/m.exec(made.source)![0];
  const placed = line.replace(/at: [\d,]+/, "at: 1, 1");
  const changed = await draw(byGroup, { ...made, source: made.source.replace(line, placed) });
  expect((await seen(changed.source)).standing).toMatchObject({ "vm-a": "web", endpoint: "rg-shop" });
  expect((await seen(changed.source)).joined).not.toContain("vm-a to web");
});

test("a change of grouping removes nothing that wasn't read, nor loses where it stood", async () => {
  const unread = { ...estate(), "network-interfaces": null, "storage-accounts": null };
  const made = await draw(byNetwork);
  const changed = await draw(byGroup, made, unread);
  expect((await seen(changed.source)).standing).toMatchObject({ "vm-a": "web", store: "rg-shop", endpoint: "rg-shop" });
  // All read again: the choice is remembered, so it moves now.
  expect((await seen((await draw({}, changed)).source)).standing).toMatchObject(inGroups);

  const grouped = await draw(byGroup);
  const back = await seen((await draw(byNetwork, grouped, unread)).source);
  expect(back.standing).toMatchObject({ "vm-a": "rg-shop", store: "rg-shop", endpoint: "data" });
  expect(back.joined).toEqual(["nsg-web to vm-a", "nsg-web to web", part, "vm-a to web"]);
});

test("--group-by takes network or resource-group, and only for azure", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  await azure();
  const output = join(at, "live.mariner");
  await run(["azure", at, "-o", output, "--group-by", "resource-group"]);
  await run(["azure", at, "-o", output]);
  expect((await seen(await readFile(output, "utf8"))).standing).toMatchObject(inGroups);
  await expect(run(["azure", at, "--group-by", "owner"])).rejects.toThrow("network or resource-group");
  await expect(run(["terraform", at, "--group-by", "network"])).rejects.toThrow("only for azure");
  await expect(run(["azure", "--commands", at, "--group-by", "network"])).rejects.toThrow("doesn't apply");
});
