/** The commands written for Azure, read as text. Nothing here runs `az` or the script. */
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { run } from "../src/cli.ts";
import { type AzureCommandOptions, azureCommands } from "../src/index.ts";

const ID = "11111111-2222-3333-4444-555555555555";

/** Each command with the lines above it, after the script's opening. */
const steps = (script: string) =>
  script
    .trimEnd()
    .split("\n\n")
    .slice(1)
    .map((block) => {
      const lines = block.split("\n");
      const at = lines.findIndex((line) => !line.startsWith("#"));
      return { comments: at, command: lines.slice(at).join("\n") };
    });

const azOnly = (script: string) =>
  steps(script)
    .map((step) => step.command)
    .filter((command) => command.startsWith("az "));

const files = (options?: AzureCommandOptions) => azureCommands(options).files.map((file) => file.replace(".json", ""));

const ACCOUNT =
  /^az account list --query '(\[\]|\[\?contains\(`\["[0-9a-f",-]+"\]`, id\)\])\.\{id: id, name: name\}' --output json > subscriptions\.json$/;
const GRAPH =
  /^az graph query --graph-query '\n[^']*\n'( --subscriptions( '[0-9a-f-]{36}')+)? --first 1000 --output json > [a-z-]+\.json$/;

test.each<AzureCommandOptions>([
  {},
  { types: ["vm", "nsg"] },
  { resourceGroups: ["shop-rg", "data_(1).rg"] },
  { subscriptions: [ID, ID.replace("1", "a")] },
  {
    types: ["microsoft.compute/virtualmachines", "Contoso.Things/widgets"],
    resourceGroups: ["a"],
    subscriptions: [ID],
  },
])("only the two commands that read, each with two lines of comment: %o", (options) => {
  const { script, files } = azureCommands(options);
  for (const { comments, command } of steps(script)) {
    expect(comments, command).toBe(2);
    expect(command).toMatch(/^(cd -- |export AZURE_|az )/);
  }
  const commands = azOnly(script);
  expect(commands).toHaveLength(files.length);
  expect(new Set(files).size).toBe(files.length);
  commands.forEach((command, at) => {
    expect(command).toMatch(command.startsWith("az account") ? ACCOUNT : GRAPH);
    expect(command.endsWith(`> ${files[at]}`)).toBe(true);
  });
  expect(script).not.toMatch(/tags|appSettings|siteConfig|osProfile|customData|sharedKey|connectionString/i);
  expect(script).toContain("export AZURE_EXTENSION_USE_DYNAMIC_INSTALL=no");
});

test("everything: a command for each kind, and one for the rest", () => {
  const all = files();
  expect(all).toEqual(expect.arrayContaining(["subscriptions", "resource-groups", "virtual-machines", "other-types"]));
  const rest = azOnly(azureCommands().script).find((command) => command.endsWith("> other-types.json"))!;
  expect(rest).toContain('where type !in~ ("microsoft.network/virtualnetworks",');
});

test("who may use what is asked of apps and services only, and identities only of what can hold one", () => {
  const { script } = azureCommands({ resourceGroups: ["a"], subscriptions: [ID] });
  const commands = azOnly(script);
  const assignments = commands.find((command) => command.endsWith("> role-assignments.json"))!;
  expect(assignments).toContain('tostring(properties.principalType) =~ "ServicePrincipal"');
  expect(assignments).toContain('resourceGroup in~ ("a")');
  // Built-in roles belong to no subscription.
  expect(commands.find((command) => command.endsWith("> role-names.json"))).not.toContain("--subscriptions");
  const identified = commands.filter((command) => command.includes("identity."));
  expect(identified.map((command) => command.split("> ")[1]!.replace(".json", ""))).toEqual([
    "virtual-machines",
    "scale-sets",
    "application-gateways",
    "web-apps",
    "kubernetes-clusters",
    "container-apps",
    "api-management",
    "logic-workflows",
    "other-types",
  ]);
});

test("chosen types bring what places them, and say so", () => {
  expect(files({ types: ["vm"] })).toEqual([
    "subscriptions",
    "resource-groups",
    "virtual-networks",
    "network-interfaces",
    "virtual-machines",
    "role-assignments",
    "role-names",
  ]);
  const { script, plan } = azureCommands({ types: ["vm"] });
  expect(script.match(/Only to place or join what you chose/g)).toHaveLength(2);
  // Nothing that could be chosen here holds an identity.
  expect(files({ types: ["storage-account"] })).not.toContain("role-assignments");
  expect(JSON.parse(plan).results.at(-3)).toEqual({
    file: "virtual-machines.json",
    kind: "virtual-machines",
    types: ["microsoft.compute/virtualmachines"],
    named: true,
  });
  expect(files({ types: ["storage-account"] })).toEqual(["subscriptions", "resource-groups", "storage-accounts"]);
  expect(files({ types: ["contoso.things/widgets"] })).toEqual([
    "subscriptions",
    "resource-groups",
    "chosen-types",
    "role-assignments",
    "role-names",
  ]);
});

test("resource groups narrow all but the networks that only place things", () => {
  const { script } = azureCommands({ types: ["vm"], resourceGroups: ["shop-rg"] });
  expect(script).toContain('where resourceGroup in~ ("shop-rg")');
  expect(script).toContain('where resourceGroup !in~ ("shop-rg")');
});

test.each<[AzureCommandOptions, string]>([
  [{ types: ["vms"] }, "isn't a type"],
  [{ types: ["microsoft.compute/x') | where 1=1"] }, "isn't a type"],
  [{ resourceGroups: ['a") | take 1'] }, "can't be the name"],
  [{ resourceGroups: ["a'; rm -rf ~; '"] }, "can't be the name"],
  [{ resourceGroups: ["two words"] }, "can't be the name"],
  [{ resourceGroups: ["$(id)"] }, "can't be the name"],
  [{ resourceGroups: ["ends."] }, "can't be the name"],
  [{ subscriptions: ["Production"] }, "isn't a subscription id"],
])("refuses what isn't a value: %o", (options, why) => {
  expect(() => azureCommands(options)).toThrow(why);
});

test("nothing that writes or reads them can start a program or open a connection", async () => {
  const folder = fileURLToPath(new URL("../src/azure", import.meta.url));
  for (const file of await readdir(folder)) {
    const code = await readFile(join(folder, file), "utf8");
    for (const [, from] of code.matchAll(/(?:from|import)\s*\(?\s*"([^"]+)"/g))
      expect(from).toMatch(/^(\.\/|\.\.\/infrastructure\.ts$|node:fs\/promises$|node:path$)/);
    expect(code).not.toMatch(/\b(fetch|require|eval|WebSocket|process)\b\s*[.(]|import\s*\(/);
  }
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

test("the command writes the script and its plan, and won't mix them with old results", async () => {
  const folder = join(at, "azure");
  expect(await run(["azure", "--commands", folder, "--types", "vm,nsg"])).toBe(0);
  expect((await readdir(folder)).sort()).toEqual(["commands.sh", "plan.json"]);
  expect(said.join()).toContain("only read");
  // Nothing has been run yet, so it may be written again.
  expect(await run(["azure", "--commands", folder])).toBe(0);

  await writeFile(join(folder, "virtual-machines.json"), "[]");
  await writeFile(join(folder, "notes.json"), "mine");
  await expect(run(["azure", "--commands", folder])).rejects.toThrow("already holds virtual-machines.json");
  expect(await run(["azure", "--commands", folder, "--force"])).toBe(0);
  expect((await readdir(folder)).sort()).toEqual(["commands.sh", "notes.json", "plan.json"]);
});

test("someone else's commands.sh is left alone", async () => {
  await writeFile(join(at, "commands.sh"), "echo mine\n");
  await expect(run(["azure", "--commands", at])).rejects.toThrow("already holds commands.sh");
});

test("says what doesn't go together, and writes nothing", async () => {
  await expect(run(["azure", "--commands", at, "-o", "x.mariner"])).rejects.toThrow("--output doesn't apply");
  await expect(run(["azure"])).rejects.toThrow("needs a folder of results, or --commands");
  await expect(run(["azure", at, "--commands", at])).rejects.toThrow("not both");
  await expect(run(["compose", at, "--types", "vm"])).rejects.toThrow("--types is only for azure");
  vi.spyOn(console, "log").mockImplementation(() => {});
  expect(await run(["azure", "--commands", join(at, "no"), "--dry-run"])).toBe(0);
  expect(await readdir(at)).toEqual([]);
});
