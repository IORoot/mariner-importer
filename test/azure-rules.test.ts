/** Security group rules in a diagram drawn from Azure. The results are invented. */
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parse } from "mariner-js";
import { afterEach, beforeEach, expect, test } from "vitest";
import { azureCommands, type AzureOptions, type Diagram, importAzure } from "../src/index.ts";

const SUB = "cccccccc-0000-0000-0000-000000000003";
const id = (type: string, name: string) =>
  `/subscriptions/${SUB}/resourceGroups/rg/providers/Microsoft.${type}/${name}`;
const row = (type: string, name: string, more: object = {}) => ({
  id: id(type, name),
  name,
  type: `microsoft.${type.toLowerCase()}`,
  resourceGroup: "rg",
  subscriptionId: SUB,
  ...more,
});
const rule = (name: string, priority: number, more: object = {}) => ({
  name,
  properties: {
    priority,
    access: "Allow",
    direction: "Inbound",
    protocol: "Tcp",
    sourceAddressPrefix: "203.0.113.7",
    destinationAddressPrefix: "10.0.0.4",
    destinationPortRange: "443",
    ...more,
  },
});
const nsg = (name: string, rules?: object[], more: object = {}) =>
  row("Network/networkSecurityGroups", name, { ...(rules && { rules }), ...more });
const vnet = id("Network/virtualNetworks", "net");
const subnetId = `${vnet}/subnets/web`;
const network = row("Network/virtualNetworks", "net", { subnets: [{ id: subnetId, name: "web" }] });
const asg = row("Network/applicationSecurityGroups", "asg-web");

const RULES = [
  rule("deny-everything", 4000, { access: "Deny", destinationPortRange: "*", direction: "Outbound" }),
  rule("allow-web", 100, { destinationPortRange: undefined, destinationPortRanges: ["80", "8000-8080"] }),
  rule("allow-members", 200, { sourceApplicationSecurityGroups: [{ id: asg.id }] }),
];

let at: string;
beforeEach(async () => {
  at = await mkdtemp(join(tmpdir(), "mariner-azure-rules-"));
});
afterEach(async () => {
  await rm(at, { recursive: true });
});

const azure = async (files: Record<string, unknown[]>, existing?: Diagram, options: AzureOptions = {}) => {
  const { plan, files: wanted } = azureCommands({});
  for (const file of wanted) {
    const data = files[file.slice(0, -5)] ?? [];
    await writeFile(join(at, file), JSON.stringify(file === "subscriptions.json" ? data : { data, skip_token: null }));
  }
  await writeFile(join(at, "plan.json"), plan);
  return importAzure(at, options, existing);
};

const read = async (source: string) => {
  const map = await parse(source);
  const get = (name: string) => map.nodes.find((node) => node.label!.includes(name))!;
  /** The labels of what stands on a thing, from the top down. */
  const on = (name: string) =>
    map.nodes
      .filter((node) => node.parent === get(name).id)
      .sort((a, b) => a.position.y - b.position.y)
      .map((node) => node.label!.replaceAll("\n", " / "));
  return { map, get, on };
};

const LISTED = [
  "Allow 80, 8000-8080 in / 100 allow-web",
  "Allow 443 in / 200 allow-members",
  "Deny any port out / 4000 deny-everything",
];

test("each group is a Platform holding its rules in one list, highest priority first", async () => {
  const guarding = nsg("nsg-web", RULES, { subnets: [{ id: subnetId }] });
  const made = await azure({
    "virtual-networks": [network],
    "network-security-groups": [guarding, nsg("nsg-unused", [rule("allow-ssh", 100, { destinationPortRange: "22" })])],
    "application-security-groups": [asg],
  });
  const { map, get, on } = await read(made.source);
  expect(on("nsg-web")).toEqual(LISTED);
  expect(on("nsg-unused")).toEqual(["Allow 22 in / 100 allow-ssh"]);
  expect(new Set(map.nodes.filter((node) => node.parent === get("nsg-web").id).map((one) => one.position.x)).size).toBe(
    1,
  );
  // Room for both lines of each label.
  const list = map.nodes
    .filter((node) => node.parent === get("nsg-web").id)
    .sort((a, b) => a.position.y - b.position.y);
  for (let at = 1; at < list.length; at++)
    expect(list[at]!.position.y - list[at - 1]!.position.y).toBeGreaterThanOrEqual(2 * list[0]!.size.depth);
  // Addresses aren't said, and an application security group in a rule gives no Link.
  expect(made.source).not.toMatch(/203\.0\.113|10\.0\.0\.4/);
  expect(map.links.filter((link) => [link.from, link.to].includes(get("asg-web").id))).toEqual([]);
  // Nothing overlaps.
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

test("security groups in a resource group stand to the left of its networks", async () => {
  const made = await azure({
    "virtual-networks": [network],
    "network-security-groups": [nsg("nsg-a", RULES), nsg("nsg-b", []), nsg("nsg-c", RULES)],
  });
  const { get } = await read(made.source);
  for (const name of ["nsg-a", "nsg-b", "nsg-c"])
    expect(get(name).position.x + get(name).size.width).toBeLessThan(get("net").position.x);
});

test("results from before rules were asked for draw none, say what to run again, and remove none", async () => {
  const before = await azure({ "network-security-groups": [nsg("nsg-web")] });
  expect(before.source).toContain("nsg-web");
  expect(before.notes.warnings.join()).toMatch(/network-security-groups\.json[^]*--commands[^]*--force/);

  const made = await azure({ "network-security-groups": [nsg("nsg-web", RULES)] });
  expect(made.notes.warnings).toEqual([]);
  const again = await azure({ "network-security-groups": [nsg("nsg-web")] }, made);
  expect((await read(again.source)).on("nsg-web")).toEqual(LISTED);
  expect(again.changes.removed).toEqual([]);
});

test("an update takes out a rule that has gone, and adds a new one", async () => {
  const made = await azure({ "network-security-groups": [nsg("nsg-web", RULES)] });
  const next = [RULES[1]!, RULES[2]!, rule("allow-ssh", 300, { destinationPortRange: "22" })];
  const updated = await azure({ "network-security-groups": [nsg("nsg-web", next)] }, made);
  expect(updated.changes.removed).toEqual(["Deny any port out 4000 deny-everything"]);
  expect(updated.changes.added).toEqual(["Allow 22 in 300 allow-ssh"]);
});

test("the command asks for the rules, and says so", () => {
  const { script } = azureCommands({ types: ["nsg"] });
  expect(script).toContain("rules = properties.securityRules");
  expect(script).toMatch(/# Reads your network security groups:.*rules/);
});
