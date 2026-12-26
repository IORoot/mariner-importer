/** A folder of Azure results in, Mariner text out. The fixtures are invented. */
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "mariner-js";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { run } from "../src/cli.ts";
import { azureCommands, importAzure, importInfrastructure, readAzure } from "../src/index.ts";

const FIXTURE = fileURLToPath(new URL("fixtures/azure", import.meta.url));

/** What each thing stands in, by their labels, once Mariner itself has read the diagram. */
const standing = async (source: string) => {
  await parse(source);
  const open: string[] = [];
  const found: Record<string, string> = {};
  for (const line of source.split("\n")) {
    if (/^\s*\}/.test(line)) open.pop();
    const [, label] = /^\s*[\w-]+ [\w-]+ "([^"]*)"/.exec(line) ?? [];
    if (label === undefined) continue;
    found[label.split("\\n")[0]!] = open.at(-1) ?? "";
    if (line.endsWith("{")) open.push(label);
  }
  return found;
};

test("subscriptions, groups, networks and subnets, with each thing where it is", async () => {
  const { source, notes } = await importAzure(FIXTURE);
  expect(await standing(source)).toEqual({
    Connectivity: "",
    "rg-network": "Connectivity",
    "vnet-hub": "rg-network",
    AzureFirewallSubnet: "vnet-hub",
    GatewaySubnet: "vnet-hub",
    "fw-hub": "AzureFirewallSubnet",
    "Shop production": "",
    "RG-Spoke": "Shop production",
    "vnet-shop": "RG-Spoke",
    web: "vnet-shop",
    data: "vnet-shop",
    apps: "vnet-shop",
    // Its resource group isn't the network's.
    "vm-web": "web",
    "nsg-web": "web",
    "nsg-shared": "RG-Spoke",
    "nsg-unused": "RG-Spoke",
    "rg-shop": "Shop production",
    stshop: "rg-shop",
    "func-orders": "apps",
    "srch-shop": "rg-shop",
  });
  expect(source).toContain('azure-functions functions-func-orders "func-orders"');
  expect(source).toContain('rectangle searchservices-srch-shop "srch-shop\\nSearch service"');
  expect(notes.plain).toEqual(new Map([["microsoft.search/searchservices", 1]]));
  expect(notes.leftOut).toEqual(
    new Map([
      ["microsoft.network/networkinterfaces", 1],
      ["microsoft.web/serverfarms", 1],
    ]),
  );
  expect(notes.warnings).toEqual([]);
});

let at: string;
let said: string[];
beforeEach(async () => {
  at = await mkdtemp(join(tmpdir(), "mariner-azure-"));
  said = [];
  vi.spyOn(console, "error").mockImplementation((text) => void said.push(text));
});
afterEach(async () => {
  vi.restoreAllMocks();
  await rm(at, { recursive: true });
});

const SUB = "cccccccc-0000-0000-0000-000000000003";
const id = (type: string, name: string) =>
  `/subscriptions/${SUB}/resourceGroups/rg/providers/Microsoft.${type}/${name}`;
const row = (type: string, name: unknown, more: object = {}) => ({
  id: id(type, String(name)),
  name,
  type: `microsoft.${type.toLowerCase()}`,
  resourceGroup: "rg",
  subscriptionId: SUB,
  ...more,
});
/** Writes results into the folder, with a plan that asks for them. */
const results = async (files: Record<string, unknown[] | string>, asked: object = {}) => {
  for (const [file, data] of Object.entries(files))
    await writeFile(
      join(at, `${file}.json`),
      typeof data === "string" ? data : JSON.stringify({ count: data.length, data, skip_token: null }),
    );
  const planned = Object.keys(files).map((file) => ({ file: `${file}.json`, ...asked }));
  await writeFile(join(at, "plan.json"), JSON.stringify({ version: 1, results: planned }));
};
const network = (name: string, subnet: string) =>
  row("Network/virtualNetworks", name, {
    subnets: [{ id: `${id("Network/virtualNetworks", name)}/subnets/${subnet}`, name: subnet, properties: {} }],
  });
const subnetId = `${id("Network/virtualNetworks", "net")}/subnets/inside`;

test("each kind of thing that says where it is stands there", async () => {
  const wired = [{ properties: { subnet: { id: subnetId } } }];
  await results({
    "virtual-networks": [network("net", "inside")],
    "scale-sets": [
      row("Compute/virtualMachineScaleSets", "set", {
        networkInterfaces: [{ properties: { ipConfigurations: wired } }],
      }),
    ],
    "application-gateways": [row("Network/applicationGateways", "gateway", { gatewayConfigurations: wired })],
    "load-balancers": [row("Network/loadBalancers", "balancer", { frontends: wired })],
    "vpn-gateways": [row("Network/virtualNetworkGateways", "vpn", { ipConfigurations: wired })],
    "private-endpoints": [row("Network/privateEndpoints", "endpoint", { subnet: subnetId.toUpperCase() })],
    "nat-gateways": [row("Network/natGateways", "nat", { subnets: [{ id: subnetId }] })],
    "kubernetes-clusters": [
      row("ContainerService/managedClusters", "cluster", { ids: [id("x/y", "other"), subnetId] }),
    ],
    "key-vaults": [row("KeyVault/vaults", "vault", { ids: [subnetId] })],
  });
  const { source } = await importAzure(at);
  expect(await standing(source)).toMatchObject({
    set: "inside",
    gateway: "inside",
    balancer: "inside",
    vpn: "inside",
    endpoint: "inside",
    // It serves the subnet, so stands by it.
    nat: "net",
    cluster: "inside",
    vault: "rg",
  });
});

test("fittings are drawn with --all, and a route table stands as an NSG does", async () => {
  const net = network("net", "inside");
  Object.assign((net as unknown as { subnets: { properties: object }[] }).subnets[0]!.properties, {
    routeTable: { id: id("Network/routeTables", "routes") },
  });
  await results({ "virtual-networks": [net], "other-types": [row("Network/routeTables", "routes")] });
  expect((await importAzure(at)).notes.leftOut).toEqual(new Map([["microsoft.network/routetables", 1]]));
  const { source } = await importAzure(at, { all: true });
  expect(await standing(source)).toMatchObject({ routes: "inside" });
});

test("a network read only to place things is drawn only if something stands in it", async () => {
  await results({ "virtual-networks": [network("unused", "a")] }, { neededOnly: true });
  expect((await importAzure(at)).source).not.toContain("unused");
});

test("a file that is missing, empty or not JSON is named, and the rest is drawn", async () => {
  await results({
    "storage-accounts": [row("Storage/storageAccounts", "kept")],
    "virtual-machines": "",
    disks: "ERROR: not logged in",
    redis: "{}",
  });
  await writeFile(
    join(at, "plan.json"),
    JSON.stringify({
      results: ["storage-accounts", "virtual-machines", "disks", "redis", "key-vaults"].map((file) => ({
        file: `${file}.json`,
      })),
    }),
  );
  const { source, notes } = await importAzure(at);
  expect(source).toContain("kept");
  expect(notes.warnings.map((warning) => warning.split(",")[0])).toEqual([
    "virtual-machines.json is empty",
    "disks.json isn't JSON",
    "redis.json doesn't hold results",
    "key-vaults.json is missing",
  ]);
});

test("results with more to come stop the import", async () => {
  await results({ disks: JSON.stringify({ data: [], skip_token: "abc" }) });
  await expect(importAzure(at)).rejects.toThrow("disks.json stopped before the last result");
});

test("says so if there is no folder, or nothing has been run", async () => {
  await expect(importAzure(join(at, "none"))).rejects.toThrow("There is no folder");
  await expect(importAzure(at)).rejects.toThrow("There are no results");
});

test("odd shapes and hostile names neither stop the import nor get out of their quotes", async () => {
  await results({
    "virtual-networks": [network('a"] {\n}\r\u2028%% <b> --> \\', "s"), { id: 1, type: [] }, null, "text"],
    "virtual-machines": [row("Compute/virtualMachines", { not: "text" }, { networkInterfaces: "none", ids: 3 })],
    "network-security-groups": [row("Network/networkSecurityGroups", "n", { subnets: [null, 4] })],
    "other-types": [row("constructor/toString", "constructor"), row("Network/thing", "t", { type: "constructor" })],
  });
  const { source } = await importAzure(at);
  await parse(source);
  expect(source).not.toContain("native code");
  expect(source.split("\n").filter((line) => line.includes("azure-vnet"))).toHaveLength(1);
});

test("an Azure diagram isn't updated yet, and another import type's never is", async () => {
  const made = await importAzure(FIXTURE);
  await expect(importAzure(FIXTURE, {}, made)).rejects.toThrow("Updating an Azure diagram isn't built yet");
  const other = { source: made.source, record: { ...made.record, importType: "compose" as const } };
  await expect(importAzure(FIXTURE, {}, other)).rejects.toThrow("The diagram was made from compose");
});

test("the command does what the library does", async () => {
  const output = join(at, "live.mariner");
  expect(await run(["azure", FIXTURE, "-o", output])).toBe(0);
  expect(await readFile(output, "utf8")).toBe((await importInfrastructure(await readAzure(FIXTURE))).source);
  expect(said.join()).toContain("Not drawn");
  await expect(run(["azure", FIXTURE, "-o", output])).rejects.toThrow("isn't built yet");
  expect(await run(["azure", FIXTURE, "-o", output, "--force"])).toBe(0);
  await expect(run(["azure", FIXTURE, "--root", "x"])).rejects.toThrow("--root doesn't apply");
  await expect(run(["azure", FIXTURE, "--types", "vm"])).rejects.toThrow("only narrows --commands");
});

test("the commands' own plan is one the folder can be read by", async () => {
  await results({ "resource-groups": [] });
  await writeFile(join(at, "plan.json"), azureCommands({ types: ["vm"] }).plan);
  const { notes } = await importAzure(at);
  expect(notes.warnings.map((warning) => warning.split(" ")[0])).toEqual([
    "subscriptions.json",
    "virtual-networks.json",
    "network-interfaces.json",
    "virtual-machines.json",
  ]);
});
