# What an import is

You have a folder of infrastructure code, and you want a picture of it. An import is one run of the importer over that folder.

## Import {#import}

<<< @/examples/out/compose.sh

An import reads a folder and writes a diagram. The diagram is [Mariner source](https://ioroot.github.io/mariner-docs/syntax/): text that names each [node](https://ioroot.github.io/mariner-docs/syntax/nodes) and each [link](https://ioroot.github.io/mariner-docs/syntax/links). A node is an *object*, such as a database, or a *platform* that others stand on, such as a subnet.

The first word after the command says what kind of code to read. That is the **import type**: `terraform`, `compose`, `kubernetes` or `azure`. Helm charts and Kustomize overlays are part of `kubernetes`, because both end up as manifests. [`azure`](/importers/azure) reads no code: it reads the results of commands that you run. [Choose an importer](/importers/) compares them.

## What it never does {#never}

An import only reads. It doesn't:

- deploy, plan or change anything
- use credentials, even if you are logged in
- talk to a cloud, a cluster or the Docker service
- go online to fetch modules, charts or images

For Terraform and Compose it runs no other program. For charts and overlays it runs `helm template` and `kubectl kustomize`, which turn files into manifests. Both are given no cluster and no way to the network.

It reads settings to find which other thing they name, and then drops them. Passwords and connection strings aren't written to the diagram or the import record.

The diagram itself does load something. A node with a product's icon gets it from `cdn.simpleicons.org` when the diagram is viewed.

## Root {#root}

A folder often holds more than one thing that is deployed by itself: a network and an application, or a folder for each stack. Each of those is a **root**:

| Import type | A root is |
|---|---|
| `terraform` | a folder you would run `terraform apply` in |
| `compose` | a folder with a Compose file |
| `kubernetes` | a chart, an overlay, or all the loose manifests together |

You don't have to list them. The importer looks through the folder and draws every root it finds in one diagram, side by side, each on a zone of its own:

<<< @/examples/out/terraform-environments.sh

<Diagram name="terraform-environments" label="Two zones, network and shop, with a link between the network in each" />

Two roots are joined only where the code makes it certain that one uses something in the other. Here the shop reads the network's Terraform state.

Use [`--root`](/reference/command#root) to import only some of them.

## Summary {#summary}

You need to know what the picture doesn't show. Every import ends with a summary:

<<< @/examples/out/terraform.txt{txt}

*Not drawn* counts what was left out, by type. *Drawn as plain shapes* lists what Mariner has no type for. An update also lists what was added, removed and changed.

The summary is written to standard error and the diagram to standard output. You can send the diagram to another program and still read the summary.

## Where next

[What is drawn](/learn/what-is-drawn) explains why some things are left out.
