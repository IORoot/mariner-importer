# Library

Everything `mariner-importer` exports. The [TypeScript quick start](/quick-start/typescript) says how to add it to a project.

## Importing a folder

Each of these reads a folder and gives a diagram. They write no files. Give `existing` to [update](/learn/keeping-up-to-date#update) a diagram; without it, a new one is made. The source they return has been checked by Mariner.

They throw an [`ImportError`](#ImportError) for anything that the person importing has to put right.

### `importTerraform` {#importTerraform}

<<< @/examples/out/signature-importTerraform.ts

Imports a folder of [Terraform](/importers/terraform), with [`TerraformOptions`](#TerraformOptions). It is one [import](/learn/what-an-import-is#import).

### `importCompose` {#importCompose}

<<< @/examples/out/signature-importCompose.ts

Imports a folder of [Docker Compose](/importers/docker-compose) files, or one file, with [`ComposeOptions`](#ComposeOptions). It is one [import](/learn/what-an-import-is#import).

### `importKubernetes` {#importKubernetes}

<<< @/examples/out/signature-importKubernetes.ts

Imports a folder of [manifests](/importers/kubernetes), [charts](/importers/helm) or [overlays](/importers/kustomize), or one manifest, with [`KubernetesOptions`](#KubernetesOptions). It is one [import](/learn/what-an-import-is#import). It runs `helm` for charts and `kubectl` for overlays.

### `importAzure` {#importAzure}

<<< @/examples/out/signature-importAzure.ts

Imports a folder of results from the [Azure](/importers/azure) commands, with [`AzureOptions`](#AzureOptions). It is one [import](/learn/what-an-import-is#import). An [update](/importers/azure#again) removes only what has gone, and moves nothing unless the [grouping](/importers/azure#group-by) changes.

### `importInfrastructure` {#importInfrastructure}

<<< @/examples/out/signature-importInfrastructure.ts

Draws an [`Infrastructure`](#Infrastructure), wherever it came from. The four functions above read a folder and then call this one. Use it to draw something that no import type reads:

<<< @/examples/library/own-type.ts

It gives:

<<< @/examples/out/library-own-type.txt{mariner}

[Updates](/learn/keeping-up-to-date#update) work as they do for a folder, as long as each `key` stays the same from one import to the next. `importType` has to be one of those that exist, and only decides which diagrams it may update.

## Azure commands

### `azureCommands` {#azureCommands}

<<< @/examples/out/signature-azureCommands.ts

The script that [`--commands`](/reference/command#commands) writes, its plan, and the names of the files that running it leaves, with [`AzureCommandOptions`](#AzureCommandOptions). It writes and runs nothing. It is not an [import](/learn/what-an-import-is#import): [`importAzure`](#importAzure) draws what running it leaves.

### `MoreAzureResults` {#MoreAzureResults}

<<< @/examples/out/signature-MoreAzureResults.ts

Thrown by [`importAzure`](#importAzure) and [`readAzure`](#readAzure) when results [stopped before the last one](/importers/azure#pages). It is an [`ImportError`](#ImportError). `script` is the `commands.sh` that fetches only the rest: save it over the first one, run it, and import again. The library writes nothing itself. With the `partial` option it isn't thrown. Like other [messages](/learn/what-an-import-is#summary), its `message` says what to put right.

### `AzureCommandOptions` {#AzureCommandOptions}

<<< @/examples/out/signature-AzureCommandOptions.ts

| Name | The same as |
|---|---|
| `types` | [`--types`](/reference/command#types) |
| `resourceGroups` | [`--resource-group`](/reference/command#resource-group) |
| `subscriptions` | [`--subscription`](/reference/command#subscription) |

It throws an [`ImportError`](#ImportError) for a value that can't be one of these, as every [import](/learn/what-an-import-is#import) does.

## Options for importing

The paths are the same as [the command's](/reference/command#every-import-type): `roots` and `files` are from the folder being imported, and `varFiles` and `valueFiles` are from the current directory.

### `AzureOptions` {#AzureOptions}

<<< @/examples/out/signature-AzureOptions.ts

| Name | The same as |
|---|---|
| `all` | [`--all`](/importers/azure#all), for [plumbing](/learn/what-is-drawn#plumbing) |
| `allLinks` | [`--all-links`](/importers/azure#all-links) |
| `types` | [`--types`](/reference/command#types) |
| `resourceGroups` | [`--resource-group`](/reference/command#resource-group) |
| `subscriptions` | [`--subscription`](/reference/command#subscription) |
| `partial` | [`--partial`](/reference/command#partial) |
| `groupBy` | [`--group-by`](/reference/command#group-by). Without it, [`importAzure`](#importAzure) uses what the record of `existing` says |
| `pick` | the [list at a terminal](/importers/azure#part). It is given a list of `{ of, name, count }`, where `of` is `type` or `resource-group`, and returns those to leave out. It isn't called if any of the three above is given |

### `TerraformOptions` {#TerraformOptions}

<<< @/examples/out/signature-TerraformOptions.ts

| Name | The same as |
|---|---|
| `roots` | [`--root`](/reference/command#root) |
| `varFiles` | [`--var-file`](/importers/terraform#var-file) |
| `vars` | [`--var`](/importers/terraform#var), by name |
| `all` | [`--all`](/importers/terraform#all) |
| `allLinks` | [`--all-links`](/importers/terraform#all-links) |

`{ all: true, allLinks: false }` draws the [plumbing](/learn/what-is-drawn#plumbing) without the hidden links, which the command can't do.

### `ComposeOptions` {#ComposeOptions}

<<< @/examples/out/signature-ComposeOptions.ts

| Name | The same as |
|---|---|
| `roots` | [`--root`](/reference/command#root) |
| `files` | [`--file`](/importers/docker-compose#file) |
| `profiles` | [`--profile`](/importers/docker-compose#profile) |
| `all` | [`--all`](/importers/docker-compose#all) |
| `allLinks` | [`--all-links`](/importers/docker-compose#all-links), for the [hidden links](/learn/what-is-drawn#hidden-links) |

### `KubernetesOptions` {#KubernetesOptions}

<<< @/examples/out/signature-KubernetesOptions.ts

| Name | The same as |
|---|---|
| `roots` | [`--root`](/reference/command#root) |
| `valueFiles` | [`--values`](/importers/helm#values) |
| `set` | [`--set`](/importers/helm#set) |
| `namespace` | [`--namespace`](/importers/kubernetes#namespace) |
| `all` | [`--all`](/importers/kubernetes#all) |
| `allLinks` | [`--all-links`](/importers/kubernetes#all-links), for the [hidden links](/learn/what-is-drawn#hidden-links) |

## What an import gives

### `Imported` {#Imported}

<<< @/examples/out/signature-Imported.ts

A [`WrittenDiagram`](#WrittenDiagram) with its [`Notes`](#Notes). It holds everything in the [summary](/learn/what-an-import-is#summary).

### `WrittenDiagram` {#WrittenDiagram}

<<< @/examples/out/signature-WrittenDiagram.ts

A [`Diagram`](#Diagram) with the [`Changes`](#Changes) that an [update](/learn/keeping-up-to-date#update) made.

### `Diagram` {#Diagram}

<<< @/examples/out/signature-Diagram.ts

The source of a diagram and its [import record](/learn/keeping-up-to-date#import-record). Pass one as `existing` to update it. An `Imported` is a `Diagram` too, so the result of one import can be given to the next.

### `Changes` {#Changes}

<<< @/examples/out/signature-Changes.ts

What an [update](/learn/keeping-up-to-date#update) did. Nodes are named by their label, and links as `api --> db`. `unread` names what an [Azure update](/importers/azure#again) kept because it wasn't read. All five are empty for a new diagram.

### `Notes` {#Notes}

<<< @/examples/out/signature-Notes.ts

The rest of the [summary](/learn/what-an-import-is#summary): warnings, and how many of each type were left out or drawn as plain shapes.

### `ImportError` {#ImportError}

<<< @/examples/out/signature-ImportError.ts

Something the person importing has to put right, such as a folder that isn't there. Show its `message` and no more: [Messages](/reference/messages) explains each one. Any other error is a fault in the program. [What an import never does](/learn/what-an-import-is#never) holds when it fails, too.

## Import records

### `readRecord` {#readRecord}

<<< @/examples/out/signature-readRecord.ts

Reads the text of an [import record](/learn/keeping-up-to-date#import-record). `path` is only for the message if it can't be read. It throws an [`ImportError`](#ImportError) if the text isn't a record, or is from a newer version.

### `writeRecord` {#writeRecord}

<<< @/examples/out/signature-writeRecord.ts

Gives the text to save for an [import record](/learn/keeping-up-to-date#import-record).

### `ImportRecord` {#ImportRecord}

<<< @/examples/out/signature-ImportRecord.ts

What an [import record](/learn/keeping-up-to-date#import-record) holds. [Import record](/reference/import-record) describes each part.

## Infrastructure

What is read from the code, before it is drawn.

### `readTerraform` {#readTerraform}

<<< @/examples/out/signature-readTerraform.ts

Reads a folder of Terraform and stops before drawing it. Use it, or either of the next two, to change what was read before you pass it to [`importInfrastructure`](#importInfrastructure). It has already chosen [what is drawn](/learn/what-is-drawn).

### `readAzure` {#readAzure}

<<< @/examples/out/signature-readAzure.ts

The same for a folder of Azure results. See [What is drawn](/learn/what-is-drawn) and [Azure](/importers/azure#drawn).

### `readCompose` {#readCompose}

<<< @/examples/out/signature-readCompose.ts

The same for Docker Compose. See [What is drawn](/learn/what-is-drawn).

### `readKubernetes` {#readKubernetes}

<<< @/examples/out/signature-readKubernetes.ts

The same for manifests, charts and overlays. See [What is drawn](/learn/what-is-drawn).

### `Infrastructure` {#Infrastructure}

<<< @/examples/out/signature-Infrastructure.ts

Everything to draw. `moved` is for things that were [renamed](/learn/keeping-up-to-date#renames), and can be empty. `reading` is a [`Reading`](#Reading).

### `Reading` {#Reading}

<<< @/examples/out/signature-Reading.ts

For something that can't be sure it read everything, as [Azure](/importers/azure#again) can't. With it, an [update](/learn/keeping-up-to-date#update) removes only what `fate` calls `gone` and moves nothing unless its platform has gone. Leave it out and whatever isn't among the nodes and links is removed.

### `ImportedNode` {#ImportedNode}

<<< @/examples/out/signature-ImportedNode.ts

One node. `type` is a Mariner [entity type](https://ioroot.github.io/mariner-docs/syntax/entity-types). `partOf` is the key of the node it belongs to and is drawn beside. A `parent` has to come before the nodes on it: see [Platforms and objects](/learn/what-is-drawn#platforms).

### `ImportedLink` {#ImportedLink}

<<< @/examples/out/signature-ImportedLink.ts

One link, between two node keys. Its own `key` is the two in order of the alphabet, with ` & ` between them. See [Links and their direction](/learn/what-is-drawn#links).

### `LinkOperator` {#LinkOperator}

<<< @/examples/out/signature-LinkOperator.ts

The kinds of link that an import draws. [Links and their direction](/learn/what-is-drawn#links) says what each one means.

### `LinkMeaning` {#LinkMeaning}

<<< @/examples/out/signature-LinkMeaning.ts

What a link says, where that changes how it is drawn. [Links](/learn/what-is-drawn#links) from or to a [part](/importers/azure#drawn) are coloured, and in a new Azure diagram a machine's parts [share a line](/importers/azure#arranged).

### `ImportType` {#ImportType}

<<< @/examples/out/signature-ImportType.ts

The [import types](/learn/what-an-import-is#import).
