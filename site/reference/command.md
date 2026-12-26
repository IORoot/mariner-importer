# Command

```txt
mariner-import <terraform|compose|kubernetes|azure> <folder> [options]
mariner-import azure --commands <folder> [options]
```

Reads a folder of infrastructure code and writes a diagram of it. If the diagram exists, it is [updated](/learn/keeping-up-to-date#update). [Install](/quick-start/install) says how to get the command.

The first word is the [import type](/learn/what-an-import-is#import). The second is the folder. `compose` and `kubernetes` also take a single file.

Options can go anywhere after the command. Write a value after a space or an equals sign: `--root shop` or `--root=shop`.

## All options

| Option | For | Repeatable |
|---|---|---|
| [`-o`, `--output <file>`](#output) | every import type | |
| [`--root <folder>`](#root) | every import type but `azure` | ✓ |
| [`--all-links`](#all-links) | every import type | |
| [`--all`](#all) | every import type | |
| [`--dry-run`](#dry-run) | every import type | |
| [`--partial`](#partial) | `azure` | |
| [`--force`](#force) | every import type | |
| [`-h`, `--help`](#help) | | |
| [`--var-file <file>`](/importers/terraform#var-file) | `terraform` | ✓ |
| [`--var <name=value>`](/importers/terraform#var) | `terraform` | ✓ |
| [`-f`, `--file <file>`](/importers/docker-compose#file) | `compose` | ✓ |
| [`--profile <name>`](/importers/docker-compose#profile) | `compose` | ✓ |
| [`--values <file>`](/importers/helm#values) | `kubernetes`, for charts | ✓ |
| [`--set <name=value>`](/importers/helm#set) | `kubernetes`, for charts | ✓ |
| [`--namespace <name>`](/importers/kubernetes#namespace) | `kubernetes` | |
| [`--commands <folder>`](#commands) | `azure` | |
| [`--types <a,b>`](#types) | `azure` | ✓ |
| [`--resource-group <name>`](#resource-group) | `azure` | ✓ |
| [`--subscription <id>`](#subscription) | `azure` | ✓ |
| [`--group-by <how>`](#group-by) | `azure` | |

## Options for every import type {#every-import-type}

### `--output` {#output}

The diagram to create or update. The short form is `-o`. The path is from the folder you are in, and its folder has to exist.

```sh
mariner-import compose ./app -o docs/app.mariner
```

The [import record](/learn/keeping-up-to-date#import-record) is written beside it, as `docs/app.mariner.import.json`.

Without `--output`, the diagram is printed and nothing is saved. That is a way to look at what an import gives, or to pass it on:

```sh
mariner-import compose ./app > once.mariner
```

A diagram saved like that has no import record, so it can't be updated.

### `--root` {#root}

Imports only this [root](/learn/what-an-import-is#root). Give it again for each one you want.

```sh
mariner-import terraform ./infra --root network --root apps/shop -o shop.mariner
```

The path is from the folder being imported, as the summary and the diagram show it. For `kubernetes` it can also be a single file.

Use the same roots each time you update a diagram. A root that you stop naming [is removed](/learn/keeping-up-to-date#one-import).

`--root` is also how to import a folder that is skipped when the importer looks for roots by itself, such as one called `examples`.

It can't be used with [`--file`](/importers/docker-compose#file), or when a single Compose file is imported.

### `--all-links` {#all-links}

Draws the [hidden links](/learn/what-is-drawn#hidden-links). What they are depends on the import type: [Terraform](/importers/terraform#all-links), [Azure](/importers/azure#all-links), [Docker Compose](/importers/docker-compose#all-links), [Kubernetes](/importers/kubernetes#all-links).

### `--all` {#all}

Draws everything the importer can read, including the [plumbing](/learn/what-is-drawn#plumbing). It includes `--all-links`. What is added depends on the import type: [Terraform](/importers/terraform#all), [Azure](/importers/azure#all), [Docker Compose](/importers/docker-compose#all), [Kubernetes](/importers/kubernetes#all).

### `--dry-run` {#dry-run}

Reads everything and prints the summary, but writes nothing.

```sh
mariner-import terraform ./infra -o infra.mariner --dry-run
```

With an `--output` that exists, the summary says what an update would add, remove and change. The diagram isn't printed, with or without `--output`.

### `--force` {#force}

Replaces the diagram, instead of updating it.

::: danger
Every change you made to the diagram is lost. If the file is in version control, commit it first.
:::

It is for a diagram whose import record is lost, for a file that no import made, and for starting again.

### `--help` {#help}

Prints the options. The short form is `-h`.

## Azure commands {#azure}

`azure` doesn't read code. It writes commands for you to run against what is in Azure, then [draws the folder of results](/importers/azure). The importer never runs `az` and never contacts Azure.

### `--commands` {#commands}

Writes `commands.sh` and `plan.json` into this folder, and makes the folder if it has to.

```sh
mariner-import azure --commands ./azure
```

Read `commands.sh`, then [run it](/importers/azure#run) where `az` is logged in. Every `az` command in it only reads, is `az account list` or `az graph query`, and has two lines saying what it reads and why. Delete any you don't want to run. Each saves a JSON file beside the script.

- It needs the `resource-graph` extension: `az extension add --name resource-graph`, which installs it on that computer only. The script doesn't install it.
- Use an account that has only the Reader role.
- The results hold names, ids and network details. Keep them out of a repository.
- A folder that already holds results is refused, unless [`--force`](#force) is given, which removes the ones about to be asked for again.

With [`--dry-run`](#dry-run) the script is printed and nothing is written. `--output`, `--root`, `--all`, `--all-links`, `--group-by` and [`--partial`](#partial) don't apply.

Each of the next three narrows what [`--commands`](#commands) asks for, and what [is drawn from a folder](/importers/azure#part).

### `--types` {#types}

Only these types, separated by commas. Give Azure's name, such as `microsoft.compute/virtualmachines`, or a short one, such as `vm` or `nsg`. What is needed to place them, such as networks for virtual machines, gets commands too, which say so. The two for [roles](/importers/azure#roles) are written only if a chosen type can have an identity. A fitting named here is drawn. A word that is neither is refused, with a list of the short names.

```sh
mariner-import azure --commands ./azure --types vm,nsg
```

### `--resource-group` {#resource-group}

Only this resource group. With `--commands`, virtual networks in other groups may still be asked for, by a command that says so, as a virtual machine is often in a network that is elsewhere.

```sh
mariner-import azure --commands ./azure --resource-group shop-rg
```

### `--subscription` {#subscription}

Only this subscription, by its id.

```sh
mariner-import azure --commands ./azure --subscription 00000000-0000-0000-0000-000000000000
```

### `--partial` {#partial}

Draws a folder whose results [stopped before the last one](/importers/azure#pages), rather than rewriting `commands.sh` to fetch the rest.

```sh
mariner-import azure ./azure --partial -o live.mariner
```

### `--group-by` {#group-by}

What things [stand in](/importers/azure#group-by): `network`, the default, or `resource-group`. It is for drawing a folder, and the import record remembers it.

```sh
mariner-import azure ./azure --group-by resource-group -o live.mariner
```

## What it prints

| Where | What |
|---|---|
| standard output | the diagram, only if there is no `--output` |
| standard error | the [summary](/learn/what-an-import-is#summary), and any [message](/reference/messages) |

## Exit codes {#exit-codes}

| Code | Means |
|---|---|
| 0 | the import worked, whether or not anything changed, and even if there were warnings |
| 1 | the import stopped, and no diagram was written. Azure results [with more to come](/importers/azure#pages) also rewrite `commands.sh` |
| 2 | the import type or the folder is missing, or there is something extra. `azure` with no folder is 1 |

## Files it writes

An import writes only the diagram and its import record, or, for Azure results [with more to come](/importers/azure#pages), `commands.sh`. [`--commands`](#commands) writes `commands.sh` and `plan.json`. Each is written to a temporary file first and then renamed, so that a stopped import doesn't leave half a diagram.

## Environment variables

None are read. Variables for [Terraform](/importers/terraform#variables) and [Compose](/importers/docker-compose#what-is-read) come from files and options, so that the same command always gives the same diagram.
