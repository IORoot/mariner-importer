/**
 * Imports real projects and checks what comes out: Mariner reads it, importing again changes nothing, and it has
 * nesting and Links. Each runs in a process of its own, all at once. `pnpm samples` downloads them the first time;
 * what they make is left in `output/`.
 */
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { parse } from "mariner-js";
import {
  type ComposeOptions,
  type Diagram,
  importCompose,
  type Imported,
  importKubernetes,
  importTerraform,
  type KubernetesOptions,
  type TerraformOptions,
} from "../src/index.ts";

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
  ["awesome-compose", "docker/awesome-compose", "2fee7d3e736cd8a6576bdbc8ac8b85508b5f5959"],
  ["example-voting-app", "dockersamples/example-voting-app", "63e9150ca17af4ed05880d4245e486481f73fcb4"],
  ["microservices-demo", "GoogleCloudPlatform/microservices-demo", "097f332bca595d1fa12c1550cf993467bbf5dab3"],
  ["opentelemetry-helm-charts", "open-telemetry/opentelemetry-helm-charts", "b2726b0c28ac97e6bb9ceb5fa3a31133428c4652"],
  ["prometheus-helm-charts", "prometheus-community/helm-charts", "a9355cc30d3e3b3b5e32738831a84de4bae5d51b"],
] as const;

const AKS = "AKS-Landing-Zone-Accelerator/Scenarios/AKS-Secure-Baseline-PrivateCluster/Terraform";
const OTEL = "opentelemetry-helm-charts/charts/opentelemetry-demo";
const PROMETHEUS = "prometheus-helm-charts/charts/kube-prometheus-stack";
/** Charts whose own charts have to be downloaded too. */
const CHARTS = [OTEL, PROMETHEUS];

type Import = (existing?: Diagram) => Promise<Imported>;
const terraform =
  (folder: string, options: TerraformOptions = {}): Import =>
  (existing) =>
    importTerraform(join(SAMPLES, folder), options, existing);
const compose =
  (folder: string, options: ComposeOptions = {}): Import =>
  (existing) =>
    importCompose(join(SAMPLES, folder), options, existing);
const kubernetes =
  (folder: string, options: KubernetesOptions = {}): Import =>
  (existing) =>
    importKubernetes(join(SAMPLES, folder), options, existing);

const CASES: Readonly<Record<string, Import>> = {
  "voting-app": compose("example-voting-app"),
  "nginx-golang-postgres": compose("awesome-compose/nginx-golang-postgres"),
  // Not all forty: Mariner takes minutes to lay those out together.
  "awesome-compose": compose("awesome-compose", {
    roots: [
      "elasticsearch-logstash-kibana",
      "nextcloud-redis-mariadb",
      "nginx-wsgi-flask",
      "prometheus-grafana",
      "react-express-mongodb",
      "traefik-golang",
    ],
  }),
  microservices: kubernetes("microservices-demo", { roots: ["release"] }),
  "microservices-chart": kubernetes("microservices-demo", { roots: ["helm-chart"] }),
  "microservices-kustomize": kubernetes("microservices-demo", { roots: ["kustomize"] }),
  "opentelemetry-demo": kubernetes(OTEL),
  "prometheus-stack": kubernetes(PROMETHEUS),
  "vm-with-infrastructure": terraform("quickstart/quickstart/101-vm-with-infrastructure"),
  "application-gateway": terraform("quickstart/quickstart/101-application-gateway"),
  "private-link-sql": terraform("quickstart/quickstart/201-private-link-sql-database"),
  "web-app-postgres-keyvault": terraform("quickstart/quickstart/201-web-app-postgres-keyvault"),
  "hub-spoke": terraform("quickstart/quickstart/301-hub-spoke"),
  "app-service": terraform("appservice-landing-zone-accelerator/scenarios/secure-baseline-multitenant/terraform"),
  "aks-all-in-one": terraform(AKS),
  "aks-four-roots": terraform(AKS, {
    roots: ["03-Network-Hub", "04-Network-LZ", "05-AKS-Supporting", "06-AKS-Cluster"],
  }),
  "azure-tre-core": terraform("AzureTRE", { roots: ["core/terraform"], vars: { tre_id: "mytre" } }),
  "azure-tre": terraform("AzureTRE", { vars: { tre_id: "mytre" } }),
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

/** Gets the charts a chart needs, without touching the user's own Helm settings. */
const downloadCharts = async (chart: string) => {
  const path = join(SAMPLES, chart);
  if (existsSync(join(path, ".mariner-ready"))) return;
  const home = await mkdtemp(join(tmpdir(), "mariner-helm-"));
  const env = { ...process.env, HELM_CACHE_HOME: home, HELM_CONFIG_HOME: home, HELM_DATA_HOME: home };
  await run("helm", ["dependency", "update", path], { env });
  await writeFile(join(path, ".mariner-ready"), "");
  await rm(home, { recursive: true });
};

const check = async (name: string) => {
  const importIt = CASES[name]!;
  const first = await importIt();
  const file = join(OUTPUT, `${name}.mariner`);
  await writeFile(file, first.source);

  const again = await importIt(first);
  if (again.source !== first.source) throw new Error("Importing again changed the diagram");
  const started = performance.now();
  const map = await parse(first.source);
  const seconds = ((performance.now() - started) / 1000).toFixed(1);
  const nested = map.nodes.filter((node) => node.parent !== undefined).length;
  // The Prometheus stack is joined up by its operator, once it is running.
  if (!nested || !(map.links.length || name === "prometheus-stack"))
    throw new Error(`${nested} nested nodes and ${map.links.length} links`);
  console.log(`✓ ${name}: ${map.nodes.length} nodes, ${map.links.length} links; Mariner laid it out in ${seconds} s`);
};

const [one] = process.argv.slice(2);
if (one) await check(one);
else {
  await Promise.all(PROJECTS.map(download));
  await Promise.all(CHARTS.map(downloadCharts));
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
