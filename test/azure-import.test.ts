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
    // Parts of the VM and the app.
    "nic-web": "rg-shop",
    "plan-shop": "rg-shop",
    "func-orders": "apps",
    "srch-shop": "rg-shop",
  });
  expect(source).toContain('azure-functions functions-func-orders "func-orders"');
  expect(source).toContain('rectangle searchservices-srch-shop "srch-shop\\nSearch service"');
  expect(notes.plain).toEqual(
    new Map([
      ["microsoft.search/searchservices", 1],
      ["microsoft.web/serverfarms", 1],
      ["microsoft.network/networkinterfaces", 1],
    ]),
  );
  expect(notes.leftOut).toEqual(
    new Map([
      // One NSG on two subnets, joined to both. One on the subnet it stands in needs no Link.
      ["security group links", 2],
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
  // The NAT gateway serves the subnet. The vault only lets it in, which is no join.
  expect(await joins(source)).toEqual(["nat --- inside"]);
});

test("a route table on a subnet is drawn, standing as an NSG does", async () => {
  const net = network("net", "inside");
  Object.assign((net as unknown as { subnets: { properties: object }[] }).subnets[0]!.properties, {
    routeTable: { id: id("Network/routeTables", "routes") },
  });
  await results({ "virtual-networks": [net], "other-types": [row("Network/routeTables", "routes")] });
  const { source, notes } = await importAzure(at);
  expect(notes.leftOut.size).toBe(0);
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
  await expect(importAzure(at)).rejects.toThrow("There is more to fetch after disks.json");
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

test("another import type's diagram is never updated", async () => {
  const made = await importAzure(FIXTURE);
  const other = { source: made.source, record: { ...made.record, importType: "compose" as const } };
  await expect(importAzure(FIXTURE, {}, other)).rejects.toThrow("The diagram was made from compose");
});

test("the command does what the library does", async () => {
  const output = join(at, "live.mariner");
  expect(await run(["azure", FIXTURE, "-o", output])).toBe(0);
  expect(await readFile(output, "utf8")).toBe((await importInfrastructure(await readAzure(FIXTURE))).source);
  expect(said.join()).toContain("Not drawn");
  expect(await run(["azure", FIXTURE, "-o", output])).toBe(0);
  expect(said.join()).toContain("Nothing has changed");
  expect(await run(["azure", FIXTURE, "-o", output, "--force"])).toBe(0);
  await expect(run(["azure", FIXTURE, "--root", "x"])).rejects.toThrow("--root doesn't apply");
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
    "role-assignments.json",
    "role-names.json",
  ]);
});

/** Every Link, with the label of each end. */
const joins = async (source: string) => {
  await parse(source);
  const labels = new Map(
    [...source.matchAll(/^\s*[\w-]+ ([\w-]+) "([^"]*)"/gm)].map(([, key, label]) => [key!, label!.split("\\n")[0]!]),
  );
  return [...source.matchAll(/^([\w-]+) (-->|---|<-->) ([\w-]+)(.*?) \[(?:[^\]]*, )?id: /gm)]
    .map(([, from, operator, to, label]) => `${labels.get(from!)} ${operator} ${labels.get(to!)}${label}`)
    .sort();
};
const ref = (type: string, name: string) => ({ id: id(type, name) });
const pool = (balancer: string) => [{ id: `${id("Network/loadBalancers", balancer)}/backendAddressPools/p` }];

test("things are joined where Azure joins them, once, the way the calls go", async () => {
  const peering = (to: string) => ({
    properties: { remoteVirtualNetwork: ref("Network/virtualNetworks", to) },
  });
  const nic = `${id("Network/networkInterfaces", "nic")}/ipConfigurations/a`;
  await results({
    "virtual-networks": [
      { ...network("net", "inside"), peerings: [peering("other")] },
      { ...network("other", "b"), peerings: [peering("net")] },
    ],
    "network-interfaces": [
      row("Network/networkInterfaces", "nic", {
        ipConfigurations: [
          {
            properties: {
              subnet: { id: subnetId },
              loadBalancerBackendAddressPools: pool("lb"),
            },
          },
        ],
        virtualMachine: id("Compute/virtualMachines", "vm"),
      }),
    ],
    "virtual-machines": [
      row("Compute/virtualMachines", "vm", {
        networkInterfaces: [ref("Network/networkInterfaces", "nic")],
        osDisk: id("Compute/disks", "os"),
        dataDisks: [{ managedDisk: ref("Compute/disks", "data") }],
      }),
    ],
    disks: [
      row("Compute/disks", "os", {
        managedBy: id("Compute/virtualMachines", "vm"),
      }),
      row("Compute/disks", "data"),
    ],
    "load-balancers": [
      row("Network/loadBalancers", "lb", {
        backends: [{ properties: { backendIPConfigurations: [{ id: nic }] } }],
      }),
    ],
    "scale-sets": [
      row("Compute/virtualMachineScaleSets", "set", {
        networkInterfaces: [
          {
            properties: {
              ipConfigurations: [{ properties: { loadBalancerBackendAddressPools: pool("lb") } }],
            },
          },
        ],
      }),
    ],
    "application-gateways": [
      row("Network/applicationGateways", "agw", {
        backends: [
          {
            properties: {
              backendIPConfigurations: [{ id: nic.toUpperCase() }],
            },
          },
        ],
      }),
    ],
    "private-endpoints": [
      row("Network/privateEndpoints", "pe", {
        subnet: subnetId,
        connections: [
          {
            properties: {
              privateLinkServiceId: id("Storage/storageAccounts", "store"),
            },
          },
        ],
      }),
    ],
    // The account names its endpoint too.
    "storage-accounts": [
      row("Storage/storageAccounts", "store", {
        ids: [id("Network/privateEndpoints", "pe")],
      }),
    ],
    "vpn-gateways": [row("Network/virtualNetworkGateways", "vpn")],
    "gateway-connections": [
      row("Network/localNetworkGateways", "office"),
      row("Network/connections", "tunnel", {
        connectionType: "IPsec",
        gateway: id("Network/virtualNetworkGateways", "vpn"),
        localGateway: id("Network/localNetworkGateways", "office"),
      }),
    ],
    "event-grid": [
      row("EventGrid/systemTopics", "topic", {
        source: id("Storage/storageAccounts", "store"),
        ids: [id("Storage/storageAccounts", "store")],
      }),
    ],
    "application-security-groups": [row("Network/applicationSecurityGroups", "asg")],
    // Anything else that holds an id.
    "web-apps": [
      row("Web/sites", "app", {
        ids: [`${id("KeyVault/vaults", "vault")}/secrets/s`],
      }),
    ],
    "key-vaults": [row("KeyVault/vaults", "vault")],
  });
  const { source, notes } = await importAzure(at);
  expect(await joins(source)).toEqual([
    "agw --> vm",
    "app --> vault",
    "lb --> set",
    "lb --> vm",
    "net <--> other : Peering",
    "pe --> store",
    "store --> topic : Events",
    "vm --- nic",
    "vm --> data",
    "vm --> os",
    "vpn <--> office : IPsec",
  ]);
  expect(notes.leftOut.has("ids of things that weren't read")).toBe(false);
});

test("an application security group is joined to its members, and ids of what wasn't read are counted", async () => {
  await results({
    "network-interfaces": [
      row("Network/networkInterfaces", "nic", {
        ipConfigurations: [
          {
            properties: {
              applicationSecurityGroups: [ref("Network/applicationSecurityGroups", "asg")],
            },
          },
        ],
      }),
    ],
    "virtual-machines": [
      row("Compute/virtualMachines", "vm", {
        networkInterfaces: [ref("Network/networkInterfaces", "nic")],
      }),
    ],
    "application-security-groups": [row("Network/applicationSecurityGroups", "asg")],
    "web-apps": [
      row("Web/sites", "app", {
        ids: [id("KeyVault/vaults", "gone"), `${id("KeyVault/vaults", "gone")}/keys/k`, id("Cache/redis", "gone")],
      }),
    ],
  });
  const { source, notes } = await importAzure(at);
  expect(await standing(source)).toMatchObject({ asg: "rg" });
  expect(await joins(source)).toEqual(["vm --- asg", "vm --- nic"]);
  expect(notes.leftOut.get("ids of things that weren't read")).toBe(2);
});

test("security group and private DNS links are counted, unless asked for", async () => {
  const zone = "Network/privateDnsZones";
  await results({
    "virtual-networks": [network("net", "inside")],
    "network-security-groups": [
      row("Network/networkSecurityGroups", "nsg", {
        networkInterfaces: [ref("Network/networkInterfaces", "nic")],
      }),
    ],
    "network-interfaces": [
      row("Network/networkInterfaces", "nic", {
        virtualMachine: id("Compute/virtualMachines", "vm"),
      }),
    ],
    "virtual-machines": [row("Compute/virtualMachines", "vm")],
    dns: [
      row(zone, "zone"),
      {
        ...row(zone, "zone"),
        id: `${id(zone, "zone")}/virtualNetworkLinks/l`,
        type: "microsoft.network/privatednszones/virtualnetworklinks",
        ids: [id("Network/virtualNetworks", "net")],
      },
    ],
  });
  const hidden = await importAzure(at);
  expect(await joins(hidden.source)).toEqual(["vm --- nic"]);
  expect(hidden.notes.leftOut.get("security group links")).toBe(1);
  expect(hidden.notes.leftOut.get("private DNS links")).toBe(1);
  const all = ["nsg --- vm", "vm --- nic", "zone --- net"];
  expect(await joins((await importAzure(at, { allLinks: true })).source)).toEqual(all);
  expect(await joins((await importAzure(at, { all: true })).source)).toEqual(expect.arrayContaining(["zone --- net"]));

  // Picked by name, as the plan says.
  const plan = JSON.parse(await readFile(join(at, "plan.json"), "utf8")) as {
    results: { file: string }[];
  };
  const named = JSON.parse(azureCommands({ types: ["nsg"] }).plan) as {
    results: { file: string }[];
  };
  const wanted = named.results.find((one) => one.file === "network-security-groups.json");
  plan.results = plan.results.map((one) => (one.file === wanted?.file ? wanted : one));
  await writeFile(join(at, "plan.json"), JSON.stringify(plan));
  expect(await joins((await importAzure(at)).source)).toEqual(["nsg --- vm", "vm --- nic"]);
});

test("a bastion that names only a virtual network stands in it", async () => {
  await results({
    "virtual-networks": [network("net", "inside")],
    bastions: [
      row("Network/bastionHosts", "bastion", {
        ids: [id("Network/virtualNetworks", "net")],
      }),
    ],
  });
  const { source } = await importAzure(at);
  expect(await standing(source)).toMatchObject({ bastion: "net" });
  expect(await joins(source)).toEqual([]);
});

test("every summary ends with what the commands can't show", async () => {
  expect(await run(["azure", FIXTURE, "-o", join(at, "live.mariner")])).toBe(0);
  const summary = said[0]!;
  expect(summary).toMatch(/What the commands can't show[^]*Kubernetes[^]*passes along a link$/);
});

const APP = "aaaaaaaa-1111-0000-0000-000000000001";
const SHARED = "aaaaaaaa-1111-0000-0000-000000000002";
/** A role's id, as an assignment or the list of roles writes it. */
const roleId = (guid: string, scope = `/subscriptions/${SUB}`) =>
  `${scope}/providers/Microsoft.Authorization/RoleDefinitions/${guid}`;
const assignment = (principalId: string, role: string, scope: string) => ({
  id: `${scope}/providers/Microsoft.Authorization/roleAssignments/${principalId}-${role}`,
  principalId,
  roleDefinitionId: roleId(role),
  scope,
});
const permitted = () => ({
  "web-apps": [
    row("Web/sites", "app", {
      principalId: APP,
      userAssigned: { [id("ManagedIdentity/userAssignedIdentities", "shared")]: { principalId: SHARED } },
    }),
  ],
  "virtual-machines": [
    row("Compute/virtualMachines", "vm", {
      userAssigned: { [id("ManagedIdentity/userAssignedIdentities", "shared")]: { principalId: SHARED } },
    }),
  ],
  "storage-accounts": [row("Storage/storageAccounts", "store")],
  "key-vaults": [row("KeyVault/vaults", "vault")],
  "role-assignments": [
    assignment(APP.toUpperCase(), "r1", `${id("Storage/storageAccounts", "store")}/blobServices/default`),
    assignment(APP, "r2", id("Storage/storageAccounts", "store")),
    assignment(SHARED, "r3", id("KeyVault/vaults", "vault")),
    assignment(APP, "r1", `/subscriptions/${SUB}/resourceGroups/rg`),
    assignment(APP, "r1", `/subscriptions/${SUB}`),
    assignment("aaaaaaaa-1111-0000-0000-000000000009", "r1", id("KeyVault/vaults", "vault")),
  ],
  "role-names": [
    { id: roleId("r1", ""), roleName: "Blob Reader" },
    { id: roleId("R2", ""), roleName: "Queue Sender" },
    { id: roleId("r3", ""), roleName: "Secrets User" },
  ],
});

test("what an identity may use, its own or a shared one, is an arrow labelled with the role, if asked for", async () => {
  await results(permitted());
  const hidden = await importAzure(at);
  expect(await joins(hidden.source)).toEqual([]);
  expect(hidden.notes.leftOut.get("permission links")).toBe(3);
  expect(hidden.notes.leftOut.get("roles over a whole resource group or subscription")).toBe(2);
  expect(hidden.notes.leftOut.get("roles of identities that nothing drawn holds")).toBe(1);
  expect(await joins((await importAzure(at, { allLinks: true })).source)).toEqual([
    'app --> store : "Blob Reader, Queue Sender"',
    "app --> vault : Secrets User",
    "vm --> vault : Secrets User",
  ]);
});

test("role names cut short don't cost the drawing, with --partial", async () => {
  const files = permitted();
  await results({ ...files, "role-names": JSON.stringify({ data: [], skip_token: "more" }) });
  const { source, notes } = await importAzure(at, { allLinks: true, partial: true });
  expect(await joins(source)).toContain("app --> vault : Unnamed role");
  expect(notes.warnings.join()).toMatch(/role-names\.2-[0-9a-f]{8}\.json is missing/);
});
