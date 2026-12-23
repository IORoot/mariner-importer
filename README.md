# Mariner importer

Turns infrastructure code into [Mariner](https://github.com/IORoot/mariner.js) diagrams, and keeps them up to date. It reads Terraform for Azure so far; AWS and Google Cloud are next.

It only reads files. It never runs Terraform, uses credentials or goes online.

## Use

Needs Node 22.18 or later and pnpm.

```sh
pnpm install
node src/cli.ts terraform ./infra -o infra.mariner
```

Run the same command again after the Terraform changes. Terraform decides what exists; your labels, colours, positions, ids and hand-added things are kept, and what you deleted stays deleted. That relies on `infra.mariner.import.json`, written beside the diagram: commit both.

| Option | Does |
|---|---|
| `-o, --output <file>` | The diagram to create or update; without it, the diagram is printed |
| `--root <folder>` | Import only this root, given from the folder being imported; repeatable |
| `--var-file <file>`, `--var <name=value>` | Terraform variables; repeatable |
| `--all-links` | Draw permission, security group and private DNS links too |
| `--all` | Draw the plumbing too, and all links |
| `--dry-run` | Say what would change and write nothing |
| `--force` | Replace a diagram that has no import record |

## What you get

- **Several roots** (`envs/dev`, `envs/prod`) are drawn side by side in one diagram, joined only where one certainly uses something in another.
- **Plumbing** such as network interfaces and role assignments isn't drawn, but decides what stands where and what is joined. The summary counts it.
- **Permission, security group and private DNS links** are left out, as they soon bury everything else. Something that exists elsewhere and is only joined by one of these is left out with them. `--all-links` draws both.
- **What Mariner has no type for** is a rectangle, with its Simple Icons icon if there is one. The icon is loaded from simpleicons.org when the diagram is viewed.
- **Names** come from the code. If one depends on a variable with no value, the block's own name is used: pass `--var` or `--var-file` for the real ones. Roots also find each other by name.
- **Remote modules** are followed if `terraform init` has downloaded them. An Azure Verified Module is drawn as what it makes even if it hasn't.

## Limits

- It shows what the code says, not what is deployed.
- `.tf.json` files and Terragrunt aren't read.
- Past about 100 Links a diagram is hard to read, and slow for Mariner to open: about 130 take 10 seconds and about 320 a minute or two. Use `--root` to import less at a time.

## As a library

```ts
import { importTerraform } from "mariner-importer";

const { source, record, changes, notes } = await importTerraform("./infra");
// Later, to update it:
const next = await importTerraform("./infra", {}, { source, record });
```

`importInfrastructure` does the same for Nodes and Links from anywhere else, which is how another import type is added.

## Develop

| Command | Does |
|---|---|
| `pnpm test` | Runs the tests |
| `pnpm samples` | Imports real Azure projects, side by side, in a minute or two; downloads them the first time |
| `pnpm typecheck` | Type-checks everything |
| `pnpm format` | Formats with Biome |
