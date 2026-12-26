/** Results that come in several pages. The results are invented. Nothing here runs `az` or the script. */
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { run } from "../src/cli.ts";
import { type AzureCommandOptions, azureCommands, importAzure, MoreAzureResults } from "../src/index.ts";

const SUB = "eeeeeeee-0000-0000-0000-000000000005";
const group = `/subscriptions/${SUB}/resourceGroups/rg-shop`;
const storage = (name: string) => ({
  id: `${group}/providers/Microsoft.Storage/storageAccounts/${name}`,
  name,
  type: "microsoft.storage/storageaccounts",
  resourceGroup: "rg-shop",
  subscriptionId: SUB,
});
const page = (data: unknown[], token: unknown = null, total?: number) =>
  JSON.stringify({ count: data.length, data, skip_token: token, total_records: total ?? data.length });

let at: string;
beforeEach(async () => {
  at = await mkdtemp(join(tmpdir(), "mariner-azure-pages-"));
});
afterEach(async () => {
  vi.restoreAllMocks();
  await rm(at, { recursive: true });
});

const put = (file: string, text: string) => writeFile(join(at, file), text);
/** Runs the commands, as it were: every file empty, but for those given. */
const azure = async (files: Record<string, string>, options: AzureCommandOptions = {}) => {
  const { plan, files: names } = azureCommands(options);
  for (const file of names) await put(file, file === "subscriptions.json" ? "[]" : page([]));
  await put("plan.json", plan);
  for (const [file, text] of Object.entries(files)) await put(file, text);
};
/** The script the import gives for the rest. */
const rest = async (): Promise<string> => {
  const error = await importAzure(at).then(
    () => expect.fail("drew part of the results as the whole"),
    (error: unknown) => error,
  );
  expect(error).toBeInstanceOf(MoreAzureResults);
  return (error as MoreAzureResults).script;
};
/** Each `az` command, with how many lines of comment are above it. */
const commandsIn = (script: string) =>
  script
    .trimEnd()
    .split("\n\n")
    .slice(1)
    .map((block) => {
      const lines = block.split("\n");
      const comments = lines.findIndex((line) => !line.startsWith("#"));
      return { comments, command: lines.slice(comments).join("\n") };
    })
    .filter(({ command }) => command.startsWith("az "));
const filesOf = (script: string) => commandsIn(script).map(({ command }) => command.split("> ").at(-1)!);

const PAGE =
  /^az graph query --graph-query '\n[^']*\n'( --subscriptions( '[0-9a-f-]{36}')+)? --first 1000 --skip-token '[A-Za-z0-9+/=_-]+' --output json > [a-z-]+\.\d+-[0-9a-f]{8}\.json$/;

test("more to come gives commands for the rest only, until everything is read and drawn", async () => {
  const options = { types: ["storage-account"], subscriptions: [SUB], resourceGroups: ["rg-shop"] };
  await azure({ "storage-accounts.json": page([storage("one")], "dG9rZW4x+/=", 3) }, options);
  const second = await rest();
  const [only, ...others] = commandsIn(second);
  expect(others).toEqual([]);
  expect(only!.comments).toBe(2);
  expect(only!.command).toMatch(PAGE);
  expect(only!.command).toContain("--skip-token 'dG9rZW4x+/='");
  // The same question as the first time, or the token means nothing.
  const query = (script: string) =>
    commandsIn(script)
      .find(({ command }) => command.includes("storageaccounts"))!
      .command.split("\n'")[0];
  expect(query(second)).toBe(query(azureCommands(options).script));
  expect(second).toContain("# Written by mariner-importer.");
  expect(second).toContain("export AZURE_EXTENSION_USE_DYNAMIC_INSTALL=no");

  const [two] = filesOf(second);
  await put(two!, page([storage("two")], "dG9rZW4y", 3));
  const third = await rest();
  const [three] = filesOf(third);
  expect(filesOf(third)).toHaveLength(1);
  expect(three).toMatch(/^storage-accounts\.3-/);

  await put(three!, page([storage("three")], null, 3));
  const { source, notes } = await importAzure(at);
  for (const name of ["one", "two", "three"]) expect(source).toContain(`"${name}"`);
  expect(notes.warnings).toEqual([]);
});

test.each(["", "ERROR: the token has expired", '{"data": 1}'])(
  "a further page that holds %j is asked for again, and the earlier one is left alone",
  async (text) => {
    await azure({ "disks.json": page([], "abc") });
    const [two] = filesOf(await rest());
    await put(two!, text);
    expect(filesOf(await rest())).toEqual([two]);
  },
);

test.each<unknown>([
  "a'; rm -rf ~; '",
  "$(id)",
  "`id`",
  "two words",
  "abc\n",
  "abc\nrm -rf ~",
  "@/etc/passwd",
  "--debug",
  "a".repeat(20_000),
  "",
  7,
  { token: "abc" },
])("a skip token that Azure wouldn't give goes into no script: %j", async (token) => {
  await azure({ "disks.json": page([], token) });
  const error = await importAzure(at).catch((error: unknown) => error);
  expect(error).not.toBeInstanceOf(MoreAzureResults);
  expect(String(error)).toContain("disks.json says there is more, but its skip token");
});

test.each([
  ["subscriptions", ["x' ; rm -rf ~ ; '"]],
  ["subscriptions", "abc"],
  ["resourceGroups", ["a'; rm -rf ~; '"]],
  ["types", ["microsoft.compute/x') | where 1=1"]],
  ["types", [7]],
])("nor does anything odd in plan.json: %s %j", async (field, value) => {
  await azure({ "disks.json": page([], "abc") });
  const plan = JSON.parse(await readFile(join(at, "plan.json"), "utf8"));
  await put("plan.json", JSON.stringify({ ...plan, [field]: value }));
  const error = await importAzure(at).catch((error: unknown) => error);
  expect(error).not.toBeInstanceOf(MoreAzureResults);
  expect((error as Error).name).toBe("ImportError");
});

test("without plan.json there is no telling what to ask for the rest", async () => {
  await azure({ "disks.json": page([], "abc") });
  await rm(join(at, "plan.json"));
  await expect(importAzure(at)).rejects.toThrow("plan.json doesn't say what was asked for");
  await expect(importAzure(at, { partial: true })).resolves.toBeDefined();
});

test("pages that don't add up to the total aren't taken for the whole", async () => {
  await azure({ "storage-accounts.json": page([storage("one")], "abc", 9) });
  const [two] = filesOf(await rest());
  await put(two!, page([storage("two")], null, 9));
  const { notes } = await importAzure(at);
  expect(notes.warnings.join()).toContain("storage-accounts.json doesn't hold every result");
});

test("--partial draws what there is, and removes nothing because of the rest", async () => {
  await azure({ "storage-accounts.json": page([storage("one"), storage("two")]) });
  const made = await importAzure(at);
  await azure({ "storage-accounts.json": page([storage("one")], "abc", 2) });
  const { source, changes, notes } = await importAzure(at, { partial: true }, made);
  expect(source).toBe(made.source);
  expect(changes.removed).toEqual([]);
  expect(changes.unread).toEqual(["two"]);
  expect(notes.warnings.join()).toMatch(/storage-accounts\.2-[0-9a-f]{8}\.json is missing/);
});

test("role assignments and role names come in pages too", async () => {
  const app = {
    ...storage("app"),
    id: `${group}/providers/Microsoft.Web/sites/app`,
    type: "microsoft.web/sites",
    kind: "app",
    principalId: "identity-1",
  };
  const role = (name: string) => `/providers/Microsoft.Authorization/roleDefinitions/${name}`;
  const may = (roleName: string, store: string) => ({
    principalId: "identity-1",
    roleDefinitionId: role(roleName),
    scope: storage(store).id,
  });
  await azure({
    "web-apps.json": page([app]),
    "storage-accounts.json": page([storage("one"), storage("two")]),
    "role-assignments.json": page([may("r1", "one")], "abc", 2),
    "role-names.json": page([{ id: role("r1"), roleName: "Reader" }], "def", 2),
  });
  const script = await rest();
  expect(commandsIn(script).every(({ comments, command }) => comments === 2 && PAGE.test(command))).toBe(true);
  const [assignments, names] = filesOf(script);
  await put(assignments!, page([may("r2", "two")], null, 2));
  await put(names!, page([{ id: role("r2"), roleName: "Writer" }], null, 2));
  const { source } = await importAzure(at, { allLinks: true });
  expect(source).toContain(": Reader");
  expect(source).toContain(": Writer");
});

test("the command rewrites commands.sh, but not with --dry-run, and never a page", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const script = () => readFile(join(at, "commands.sh"), "utf8");
  expect(await run(["azure", "--commands", at])).toBe(0);
  const first = await script();
  await azure({ "disks.json": page([], "abc") });

  await expect(run(["azure", at, "--dry-run"])).rejects.toThrow("Without --dry-run");
  expect(await script()).toBe(first);
  await expect(run(["azure", at, "-o", join(at, "live.mariner"), "--force"])).rejects.toThrow("commands for the rest");
  const [two, ...others] = filesOf(await script());
  expect(others).toEqual([]);
  expect((await readdir(at)).filter((name) => name.endsWith(".mariner"))).toEqual([]);
  expect(await readFile(join(at, "disks.json"), "utf8")).toBe(page([], "abc"));

  await put(two!, page([]));
  expect(await run(["azure", at, "--partial", "--dry-run"])).toBe(0);
  // Asking again for everything keeps the old page, and doesn't take it for a page of the new results.
  await new Promise((done) => setTimeout(done, 5));
  expect(await run(["azure", "--commands", at, "--force"])).toBe(0);
  expect(await readdir(at)).toContain(two);
  const plan = await readFile(join(at, "plan.json"), "utf8");
  await put("disks.json", page([], "abc"));
  expect(await readFile(join(at, "plan.json"), "utf8")).toBe(plan);
  expect(filesOf(await rest())).not.toContain(two);
});

test("someone else's commands.sh is left alone, and --partial is for drawing Azure", async () => {
  await azure({ "disks.json": page([], "abc") });
  await put("commands.sh", "echo mine\n");
  await expect(run(["azure", at])).rejects.toThrow("didn't write");
  expect(await readFile(join(at, "commands.sh"), "utf8")).toBe("echo mine\n");
  await expect(run(["compose", at, "--partial"])).rejects.toThrow("--partial is only for azure");
  await expect(run(["azure", "--commands", at, "--partial"])).rejects.toThrow("--partial doesn't apply");
});

test.each([
  ["a total above its rows and no token", page([storage("one")], null, 9)],
  ["more but a token Azure wouldn't give", page([storage("one")], "two words", 9)],
])("rows from a file with %s are drawn, but it isn't taken for the whole", async (_, result) => {
  await azure({ "storage-accounts.json": page([storage("one"), storage("two")]) });
  const made = await importAzure(at);
  await azure({ "storage-accounts.json": result });
  const fresh = await importAzure(at, { partial: true });
  expect(fresh.source).toContain('"one"');
  expect(fresh.notes.warnings.join()).toMatch(/storage-accounts\.json .*is drawn, and nothing is removed/);
  const again = await importAzure(at, { partial: true }, made);
  expect(again.source).toBe(made.source);
  expect(again.changes.unread).toEqual(["two"]);
});

test("interfaces from other groups come in pages too", async () => {
  const options = { types: ["vm"], resourceGroups: ["rg-shop"] };
  await azure({ "network-interfaces-elsewhere.json": page([], "abc") }, options);
  const script = await rest();
  expect(filesOf(script)).toEqual([expect.stringMatching(/^network-interfaces-elsewhere\.2-/)]);
  expect(commandsIn(script)[0]!.command).toContain('resourceGroup !in~ ("rg-shop")');
});
