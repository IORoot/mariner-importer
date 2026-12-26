/** An Application Gateway joined to the Key Vault that holds its certificates. The results are invented. */
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parse } from "mariner-js";
import { afterEach, beforeEach, expect, test } from "vitest";
import { azureCommands, importAzure } from "../src/index.ts";

const SUB = "cccccccc-0000-0000-0000-000000000003";
const row = (type: string, name: string, group: string, more: object = {}) => ({
  id: `/subscriptions/${SUB}/resourceGroups/${group}/providers/Microsoft.${type}/${name}`,
  name,
  type: `microsoft.${type.toLowerCase()}`,
  resourceGroup: group,
  subscriptionId: SUB,
  ...more,
});
const gateway = (more: object) => row("Network/applicationGateways", "gateway", "rg", more);
const vault = row("KeyVault/vaults", "Kv-Shop", "rg-secrets");

let at: string;
beforeEach(async () => {
  at = await mkdtemp(join(tmpdir(), "mariner-azure-certificates-"));
});
afterEach(async () => {
  await rm(at, { recursive: true });
});

const azure = async (files: Record<string, unknown[]>) => {
  const { plan, files: wanted } = azureCommands({});
  for (const file of wanted) {
    const data = files[file.slice(0, -5)] ?? [];
    await writeFile(join(at, file), JSON.stringify(file === "subscriptions.json" ? data : { data, skip_token: null }));
  }
  await writeFile(join(at, "plan.json"), plan);
  return importAzure(at);
};

test("only the names of the vaults are picked out of a gateway's certificate settings, by Azure itself", () => {
  const command = azureCommands()
    .script.split("\n\n")
    .find((step) => step.endsWith("> application-gateways.json"))!;
  expect(command).toContain(
    String.raw`vaults = extract_all(@"(?i)https://([a-z0-9-]+)\.vault\.", strcat(tostring(properties.sslCertificates), tostring(properties.trustedRootCertificates)))`,
  );
  expect(command.match(/Certificates\b/g)).toHaveLength(2);
});

test("an arrow of its own colour goes from a gateway to each vault that holds its certificates", async () => {
  const { source } = await azure({
    // Named twice, as two certificates in one vault are.
    "application-gateways": [gateway({ vaults: ["kv-shop", "KV-SHOP"] })],
    "key-vaults": [vault, row("KeyVault/vaults", "kv-other", "rg")],
  });
  const map = await parse(source);
  const label = (id: string) => map.nodes.find((node) => node.id === id)!.label;
  expect(map.links.map((link) => [label(link.from!), label(link.to!), link.label])).toEqual([
    ["gateway", "Kv-Shop", "Certificates"],
  ]);
  expect(source).toMatch(/--> \S+ : Certificates \[color: #7c3aed, /);
});

test("a vault that wasn't read is counted, not guessed at", async () => {
  const { source, notes } = await azure({ "application-gateways": [gateway({ vaults: ["kv-gone"] })] });
  expect(source).not.toContain("Certificates");
  expect(notes.leftOut.get("ids of things that weren't read")).toBe(1);
});

test("results from before vault names were asked for say to write the commands again", async () => {
  const { notes } = await azure({ "application-gateways": [gateway({})], "key-vaults": [vault] });
  expect(notes.warnings).toEqual([expect.stringContaining("application-gateways.json holds no vault names")]);
});
