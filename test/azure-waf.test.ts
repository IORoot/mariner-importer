/** Web application firewall policies in a diagram drawn from Azure. The results are invented. */
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parse } from "mariner-js";
import { afterEach, beforeEach, expect, test } from "vitest";
import { azureCommands, type Diagram, importAzure } from "../src/index.ts";

const SUB = "dddddddd-0000-0000-0000-000000000004";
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
const POLICY = "Network/applicationGatewayWebApplicationFirewallPolicies";
const gateway = row("Network/applicationGateways", "agw-shop", { vaults: [] });
const rule = (name: string, priority: number, action: string, more: object = {}) => ({
  name,
  priority,
  action,
  ruleType: "MatchRule",
  matchConditions: [{ operator: "IPMatch", matchValues: ["203.0.113.7"] }],
  ...more,
});
const RULES = [rule("blockBad", 20, "Block"), rule("allowOffice", 10, "Allow")];
const SETS = [{ ruleSetType: "OWASP", ruleSetVersion: "3.2" }];
const policy = (more: object = { customRules: RULES, managedRuleSets: SETS }) =>
  row(POLICY, "waf-shop", { gateways: [{ id: gateway.id }], listeners: null, ...more });

let at: string;
beforeEach(async () => {
  at = await mkdtemp(join(tmpdir(), "mariner-azure-waf-"));
});
afterEach(async () => {
  await rm(at, { recursive: true });
});

const azure = async (files: Record<string, unknown[]>, existing?: Diagram) => {
  const { plan, files: wanted } = azureCommands({});
  for (const file of wanted) {
    const data = files[file.slice(0, -5)] ?? [];
    await writeFile(join(at, file), JSON.stringify(file === "subscriptions.json" ? data : { data, skip_token: null }));
  }
  await writeFile(join(at, "plan.json"), plan);
  return importAzure(at, {}, existing);
};

const read = async (source: string) => {
  const map = await parse(source);
  const get = (name: string) => map.nodes.find((node) => node.label!.includes(name))!;
  const list = (name: string) =>
    map.nodes.filter((node) => node.parent === get(name).id).sort((a, b) => a.position.y - b.position.y);
  const on = (name: string) => list(name).map((node) => node.label!.replaceAll("\n", " / "));
  return { map, get, list, on };
};

const LISTED = ["Allow / 10 allowOffice", "Block / 20 blockBad", "Managed rules / OWASP 3.2"];
const files = (one: object) => ({ "application-gateways": [gateway], "waf-policies": [one] });

test("a policy is a Platform listing its rules, with one Link to its gateway", async () => {
  const made = await azure(files(policy()));
  const { map, get, list, on } = await read(made.source);
  expect(on("waf-shop")).toEqual(LISTED);
  expect(new Set(list("waf-shop").map((node) => node.position.x)).size).toBe(1);
  const inside = new Set(list("waf-shop").map((node) => node.id));
  const ends = [get("waf-shop").id, get("agw-shop").id].sort();
  expect(map.links.map((link) => [link.from, link.to].sort())).toEqual([ends]);
  expect(map.links.some((link) => inside.has(link.from!) || inside.has(link.to!))).toBe(false);
  expect(made.source).not.toContain("203.0.113");
  expect(made.notes.warnings).toEqual([]);
});

test("a policy set only on a listener is joined to that listener's gateway", async () => {
  const listeners = [{ id: `${gateway.id}/httpListeners/web` }];
  const made = await azure(files({ ...policy(), gateways: null, listeners }));
  expect((await read(made.source)).map.links).toHaveLength(1);
});

test("an update takes out a rule that has gone, and keeps those from results that don't say", async () => {
  const made = await azure(files(policy()));
  const fewer = await azure(files(policy({ customRules: [RULES[1]!], managedRuleSets: null })), made);
  expect(fewer.changes.removed).toEqual(["Block 20 blockBad", "Managed rules OWASP 3.2"]);

  const old = await azure({ "other-types": [row(POLICY, "waf-shop")] }, made);
  expect((await read(old.source)).on("waf-shop")).toEqual(LISTED);
  expect(old.changes.removed.join()).not.toMatch(/allowOffice|blockBad|OWASP/);
  expect(old.notes.warnings.join()).toMatch(/web application firewall[^]*--commands[^]*--force/);
});

test("the command for them only reads, and waf chooses it", () => {
  const { script, files } = azureCommands({ types: ["waf"] });
  expect(files).toContain("waf-policies.json");
  expect(script).toContain("customRules = properties.customRules");
  expect(script).toMatch(/# Reads your web application firewall policies:.*rules/);
});

test("a policy stands level with its gateway", async () => {
  const net = row("Network/virtualNetworks", "net", {
    subnets: [{ id: `${id("Network/virtualNetworks", "net")}/subnets/a`, name: "a" }],
  });
  const inside = { subnet: { id: `${net.id}/subnets/a` } };
  const made = await azure({
    ...files(policy()),
    "virtual-networks": [net],
    "virtual-machines": [
      row("Compute/virtualMachines", "vm", { networkInterfaces: [{ id: id("Network/networkInterfaces", "nic") }] }),
    ],
    "network-interfaces": [row("Network/networkInterfaces", "nic", { ipConfigurations: [{ properties: inside }] })],
    "application-gateways": [{ ...gateway, gatewayConfigurations: [{ properties: inside }] }],
  });
  const { get } = await read(made.source);
  expect(get("waf-shop").position.y).toBe(get("agw-shop").position.y);
});

test("results from before rules were asked for name the files to fetch again", async () => {
  const { notes } = await azure({
    "network-security-groups": [row("Network/networkSecurityGroups", "nsg")],
    "other-types": [row(POLICY, "waf-shop")],
  });
  expect(notes.warnings).toEqual([
    expect.stringMatching(/network-security-groups\.json and public-ip-addresses\.json/),
    expect.stringMatching(/run the one for waf-policies\.json/),
  ]);
});
