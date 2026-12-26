# Architecture

How the importer's own code is arranged, for anyone who wants to change it. To use the importer you need none of this.

## The two halves

Every [import](/learn/what-an-import-is#import) goes through the same three steps:

```text
folder ──▶ import type ──▶ Infrastructure ──▶ diagram ──▶ Mariner source
           terraform        nodes, links,     new, or       + import record
           compose          renames, notes    updated
           kubernetes
           azure
```

[`Infrastructure`](/reference/library#Infrastructure) is where the halves meet. An import type knows its own kind of code and nothing of Mariner's text. The diagram half knows Mariner's text and nothing of where the nodes came from. So a rule about Compose can't break an update, and a fix to updates reaches every import type.

| Code | Does |
|---|---|
| `src/infrastructure.ts` | Says what every import type has to give |
| `src/terraform/` | Reads Terraform without running it |
| `src/terraform/azure/` | Decides what Azure resources look like, where they stand and what joins them |
| `src/azure/` | Writes the commands for Azure and reads what they leave, without running them |
| `src/compose/` | Reads Compose files as `docker compose up` would |
| `src/kubernetes/` | Finds manifests, charts and overlays, and reads what they make |
| `src/containers/` | Holds what Compose and Kubernetes share: images, addresses in settings, and roots |
| `src/diagram/` | Writes the source, updates it, arranges a new Azure diagram, holds old grids in place, and has Mariner check it |
| `src/index.ts` | Is the [library](/reference/library) |
| `src/cli.ts` | Is the [command](/reference/command), and does nothing the library can't, except read and write the diagram's files |

## What the diagram half relies on

An import type has to keep to these. Nothing checks them for you.

- **A key stays the same** from one import to the next. It is the only way an update finds a node again, and with it [your changes](/learn/keeping-up-to-date#your-changes). [Import record](/reference/import-record#keys) shows what keys look like. One thing drawn on several platforms has ` @ ` and the platform's key at the end, so that an update can match each of them.
- **No two nodes have the same key.**
- **A platform comes before whatever stands on it.**
- **A new key for an old thing is in `moved`**, from the old key to the new one.

## How an update works

`src/diagram/diagram.ts` compares three things: what the code says now, what the [import record](/reference/import-record) says was written last time, and what is in the diagram. If the diagram differs from the record, a person changed it, and their version stays.

It edits the source line by line, so comments, spacing and anything added by hand come through untouched. That works because Mariner has one statement to a line.

`src/diagram/check.ts` then asks Mariner whether it can read the result. It does this without laying out the links, which takes Mariner most of a minute when there are hundreds.

## Where to make a change

| To | Change |
|---|---|
| draw another [Azure type](/reference/azure-types) | the tables in `src/azure/types.ts` |
| change what a live Azure resource stands in | `src/azure/draw.ts` |
| change what joins two Terraform resources, or which way | `src/terraform/azure/draw.ts` |
| recognise another [container image](/reference/container-images) | the list in `src/containers/images.ts` |
| find a service named in a new kind of setting | `src/containers/hosts.ts` |
| add an option | `src/cli.ts`, and the options of the import type it is for |
| add an import type | a folder in `src/` that gives an `Infrastructure`, its name in `src/infrastructure.ts`, a function in `src/index.ts`, and the command in `src/cli.ts` |

A link that nearly every service would have belongs behind [`--all-links`](/learn/what-is-drawn#hidden-links), or it buries the rest.

## Tests

Tests go in the way a person does: a folder in, a diagram out. They say what someone would see, not how it was worked out, so the code behind can change without them.

| Command | Checks |
|---|---|
| `pnpm test` | small projects written for the tests, in `test/fixtures/` |
| `pnpm samples` | real projects from GitHub: Mariner reads the result, and importing again changes nothing |

Run both after changing how anything is read or drawn, then read the diagrams that `pnpm samples` leaves in `output/`.

The [design specs](https://github.com/IORoot/mariner-importer/tree/main/docs/superpowers/specs) say why things are as they are.
