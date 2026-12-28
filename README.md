# Mariner importer

![Importer 0.2.0](https://img.shields.io/badge/Importer-0.2.0-555) ![Mariner.js 0.7.1](https://img.shields.io/badge/Mariner.js-0.7.1-e03a2f) <!-- versions -->

Turns infrastructure code into [Mariner](https://github.com/IORoot/mariner.js) diagrams, and keeps them up to date. It reads:

- **Terraform** for Azure; AWS and Google Cloud are next
- **Docker Compose**
- **Kubernetes** manifests, Helm charts and Kustomize overlays
- **Azure** as it is running, from the results of read-only commands that you run

It never deploys anything, uses credentials or goes online. For live Azure it writes `az` commands, and you run them.

The [documentation](https://ioroot.github.io/mariner-importer/) has quick starts, a tutorial and a page for each kind of import.

## Use

Needs Node 22.18 or later. Charts also need `helm`, and overlays `kubectl`. Live Azure needs `az` wherever you run its commands, not necessarily here.

```sh
npm install -g mariner-importer
mariner-import terraform ./infra -o infra.mariner
mariner-import compose ./app -o app.mariner
mariner-import kubernetes ./deploy -o cluster.mariner
mariner-import azure --commands ./azure   # then: sh ./azure/commands.sh
mariner-import azure ./azure -o live.mariner   # --all-links shows which apps may use what
```

Run the same command again after the code changes. The code decides what exists; your labels, colours, positions, ids and hand-added things are kept, and what you deleted stays deleted. That relies on `infra.mariner.import.json`, written beside the diagram: commit both.

| Option | Does |
|---|---|
| `-o, --output <file>` | The diagram to create or update; without it, the diagram is printed |
| `--root <folder>` | Import only this root, given from the folder being imported; repeatable |
| `--all-links` | Draw the links that are usually too many to read |
| `--all` | Draw the plumbing too, and all links |
| `--dry-run` | Say what would change and write nothing |
| `--force` | Replace a diagram that has no import record |

| Only for | Option | Does |
|---|---|---|
| Terraform | `--var-file <file>`, `--var <name=value>` | Variables; repeatable |
| Compose | `-f, --file <file>` | Use this file, given from the folder, not the standard ones; repeatable |
| Compose | `--profile <name>` | Include the services behind this profile; repeatable |
| Helm | `--values <file>`, `--set <name=value>` | Chart values, for every chart imported; repeatable |
| Kubernetes | `--namespace <name>` | Where whatever names no namespace goes |
| Azure | `--commands <folder>` | Write the commands for you to run |
| Azure | `--types <a,b>`, `--resource-group <name>`, `--subscription <id>` | Ask for, or draw, only these |
| Azure | `--group-by <network\|resource-group>` | What things stand in |
| Azure | `--partial` | Draw results that aren't all there |

`--root` is for every kind but Azure.

## What you get

**Several roots** (Terraform roots, Compose projects, charts or overlays) are drawn side by side in one diagram, joined only where one certainly uses something in another. The summary counts whatever wasn't drawn.

### Terraform

- **Plumbing** such as network interfaces and role assignments isn't drawn, but decides what stands where and what is joined.
- **Permission, security group and private DNS links** are left out, as they soon bury everything else. Something that exists elsewhere and is only joined by one of these is left out with them. `--all-links` draws both.
- **What Mariner has no type for** is a rectangle, with its product's icon if there is one.
- **Names** come from the code. If one depends on a variable with no value, the block's own name is used: pass `--var` or `--var-file` for the real ones. Roots also find each other by name.
- **Remote modules** are followed if `terraform init` has downloaded them. An Azure Verified Module is drawn as what it makes even if it hasn't.

### Docker Compose

- Services stand on their networks, in a Docker host, with their named volumes. Mounted folders are drawn only with `--all`.
- It reads what `docker compose up` would: the override file, `.env`, `extends` and `include`. Variables set only in your shell aren't used.

### Kubernetes

- Each workload is drawn once, in its namespace, with its number of replicas. Services aren't drawn: they are the labels on the lines, such as `web :80`.
- Ingress, Gateway API, Traefik and Istio routes are the ways in.
- ConfigMaps, Secrets, permissions, Jobs, Helm hooks and types it doesn't know are left out; `--all` draws all but the hooks.
- Helm and kubectl only write out manifests here. They are given no cluster and no way to the network, so a chart's own charts must be downloaded first.

### Azure

- `commands.sh` only reads, with `az account list` and `az graph query`. Use an account with only the Reader role. It needs `az extension add --name resource-graph`, which installs on your computer only.
- The commands can be run on another machine, or in Azure Cloud Shell on Windows: copy `commands.sh` and `plan.json` there, and the results back.
- Keep the results out of a repository. They and the diagram show open ports, from your security group rules, and the results hold allowed and public IP addresses, and whatever your web application firewall rules match. The import record holds resource ids, which include subscription ids.
- App settings and connection strings are never asked for, as they hold passwords, so what they connect isn't drawn.

The [Azure page](https://ioroot.github.io/mariner-importer/importers/azure) says more.

### Compose and Kubernetes

- **Arrows** come from settings that name another service (`DB_HOST=db`), and in Compose from `depends_on` too. An address that is only in a program's own code can't be seen.
- **Telemetry links**, from settings such as `OTEL_EXPORTER_OTLP_ENDPOINT`, are left out unless `--all-links` is given.
- **Well-known images** are drawn as what they are: Postgres as a database, Traefik as a proxy.
- **Passwords** and other values never reach the diagram or its record.

Icons are loaded from simpleicons.org when the diagram is viewed.

## Limits

- From code, it shows what the code says, not what is running. From Azure, only what Azure Resource Graph holds and your login can read.
- `.tf.json` files, Terragrunt, and what Argo CD, Flux or an operator would make aren't read.
- Past about 100 Links a diagram is hard to read, and slow for Mariner to open, taking up to minutes. Use `--root` to import less at a time.

## As a library

```ts
import { importTerraform } from "mariner-importer";

const { source, record, changes, notes } = await importTerraform("./infra");
// Later, to update it:
const next = await importTerraform("./infra", {}, { source, record });
```

`importCompose`, `importKubernetes` and `importAzure` work the same way. `importInfrastructure` does the same for Nodes and Links from anywhere else, which is how another import type is added.

## Develop

| Command | Does |
|---|---|
| `pnpm test` | Runs the tests |
| `pnpm build` | Compiles the command and library into `dist/`, as publishing does |
| `pnpm samples` | Imports real projects, side by side, in about a minute; downloads them the first time, which needs `helm` |
| `pnpm typecheck` | Type-checks everything |
| `pnpm format` | Formats with Biome |
