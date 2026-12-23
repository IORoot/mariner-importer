/**
 * Imports real projects and checks what comes out: Mariner reads it, importing again changes nothing, and it has
 * nesting and Links. Each runs in a process of its own, all at once. `pnpm samples` downloads them the first time;
 * what they make is left in `output/`.
 */
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { parse } from "mariner-js";
import { importTerraform, type TerraformOptions } from "../src/index.ts";

const run = promisify(execFile);
const HERE = fileURLToPath(new URL("..", import.meta.url));
const SAMPLES = join(HERE, ".samples");
const OUTPUT = join(HERE, "output");

/** Folder, repository and commit. Pinned, so that a failure is this project's doing. */
const PROJECTS = [
  ["quickstart", "Azure/terraform", "113c1726cf3bdc3d0cdba623f5bb52598bfc159a"],
  [
    "appservice-landing-zone-accelerator",
    "Azure/appservice-landing-zone-accelerator",
    "5153a9ae14e56488455a0a9820c9f7461d2c1a35",
  ],
  ["AKS-Landing-Zone-Accelerator", "Azure/AKS-Landing-Zone-Accelerator", "e6c71c1554f36119b9ae5b92d8cd3bed62356cc2"],
  ["AzureTRE", "microsoft/AzureTRE", "c9a98aa0027c7608d787f7207ffb7870cc03f2df"],
] as const;

const AKS = "AKS-Landing-Zone-Accelerator/Scenarios/AKS-Secure-Baseline-PrivateCluster/Terraform";
const CASES: Readonly<Record<string, readonly [string, TerraformOptions]>> = {
  "vm-with-infrastructure": ["quickstart/quickstart/101-vm-with-infrastructure", {}],
  "application-gateway": ["quickstart/quickstart/101-application-gateway", {}],
  "private-link-sql": ["quickstart/quickstart/201-private-link-sql-database", {}],
  "web-app-postgres-keyvault": ["quickstart/quickstart/201-web-app-postgres-keyvault", {}],
  "hub-spoke": ["quickstart/quickstart/301-hub-spoke", {}],
  "app-service": ["appservice-landing-zone-accelerator/scenarios/secure-baseline-multitenant/terraform", {}],
  "aks-all-in-one": [AKS, {}],
  "aks-four-roots": [AKS, { roots: ["03-Network-Hub", "04-Network-LZ", "05-AKS-Supporting", "06-AKS-Cluster"] }],
  "azure-tre-core": ["AzureTRE", { roots: ["core/terraform"], vars: { tre_id: "mytre" } }],
  "azure-tre": ["AzureTRE", { vars: { tre_id: "mytre" } }],
};

const download = async ([folder, repository, commit]: (typeof PROJECTS)[number]) => {
  const path = join(SAMPLES, folder);
  if (existsSync(path)) return;
  await mkdir(path, { recursive: true });
  const git = (...args: string[]) => run("git", ["-c", "core.hooksPath=/dev/null", "-C", path, ...args]);
  await git("init", "-q");
  await git("fetch", "-q", "--depth", "1", `https://github.com/${repository}.git`, commit);
  await git("checkout", "-q", "FETCH_HEAD");
};

const check = async (name: string) => {
  const [folder, options] = CASES[name]!;
  const first = await importTerraform(join(SAMPLES, folder), options);
  const file = join(OUTPUT, `${name}.mariner`);
  await writeFile(file, first.source);

  const again = await importTerraform(join(SAMPLES, folder), options, first);
  if (again.source !== first.source) throw new Error("Importing again changed the diagram");
  const started = performance.now();
  const map = await parse(first.source);
  const seconds = ((performance.now() - started) / 1000).toFixed(1);
  const nested = map.nodes.filter((node) => node.parent !== undefined).length;
  if (!nested || !map.links.length) throw new Error(`${nested} nested nodes and ${map.links.length} links`);
  console.log(`✓ ${name}: ${map.nodes.length} nodes, ${map.links.length} links; Mariner laid it out in ${seconds} s`);
};

const [one] = process.argv.slice(2);
if (one) await check(one);
else {
  await Promise.all(PROJECTS.map(download));
  await mkdir(OUTPUT, { recursive: true });
  // The slowest first; no more at once than leaves the computer usable.
  const waiting = Object.keys(CASES).reverse();
  const work = async () => {
    for (let name = waiting.shift(); name; name = waiting.shift()) {
      try {
        const { stdout } = await run(process.execPath, [fileURLToPath(import.meta.url), name]);
        process.stdout.write(stdout);
      } catch (error) {
        process.exitCode = 1;
        console.log(`✗ ${name}: ${(error as { stderr?: string }).stderr?.trim() || String(error)}`);
      }
    }
  };
  await Promise.all(Array.from({ length: 4 }, work));
}
