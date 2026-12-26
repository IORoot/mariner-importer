# What is drawn

A small web app in Terraform can be forty resources. A diagram with forty boxes is not a diagram of a web app. These are the rules the importer uses to choose, whatever it reads.

## Platforms and objects {#platforms}

Code is written in files, but infrastructure is in places. The importer ignores how the code is arranged and nests things by where they run:

| Import type | From the outside in |
|---|---|
| `terraform` | subscription, resource group, virtual network, subnet |
| `compose` | Docker host, network |
| `kubernetes` | cluster, namespace |

Modules, files and folders aren't drawn. A virtual machine made three modules down stands in its subnet like any other.

## Plumbing {#plumbing}

A virtual machine has a network interface, the interface names a subnet, and the subnet has an association with a security group. Draw them all and the machine is lost.

These parts are **plumbing**. Plumbing isn't drawn, but it is read. The interface decides which subnet the machine stands in. A role assignment decides that an app and a key vault are joined. The [summary](/learn/what-an-import-is#summary) counts the plumbing it left out.

[`--all`](/reference/command#all) draws it, for when you want to see everything.

What is [read from a running Azure](/importers/azure#drawn) is different: plumbing that belongs to one thing, such as a virtual machine's network interface, is drawn beside it.

## Links and their direction {#links}

Infrastructure code rarely says "A calls B". It says it sideways: a setting called `DATABASE_HOST` with the name of a server in it. The importer reads settings for names it knows, and draws a link for each one it finds.

| Link | Means |
|---|---|
| `a --> b` | a uses b |
| `a <--> b` | each uses the other, or the two are peers |
| `a --- b` | they are joined, and neither is known to call the other |

There is one link for each pair, however many settings say so.

A link that exists only inside a program can't be found. If your API has the address of a service written in its own code, add that link by hand. It [will be kept](/learn/keeping-up-to-date#your-changes).

## Hidden links {#hidden-links}

Some links are true of nearly everything. If twelve services all send traces to one collector, there are twelve lines to it, and they hide the four that matter.

The importer leaves out these kinds:

| Kind | Import type | What it is |
|---|---|---|
| permission links | `terraform`, `azure` | a role assignment or access policy |
| security group links | `terraform` | a network security group and what it guards. `azure` [draws them](/importers/azure#guards) |
| private DNS links | `terraform`, `azure` | a private DNS zone, and the networks and services that use it |
| telemetry links | `compose`, `kubernetes` | a setting that says where to send traces, metrics or errors |

The summary counts them. If two things are also joined for another reason, that link is drawn. [`--all-links`](/reference/command#all-links) draws them all.

## Plain shapes {#plain-shapes}

Mariner has a drawing for each common Azure service, but not for all of them. Something important with no drawing of its own is a rectangle. Its label has a second line that says what it is, such as `Search service`, and it has its product's icon if there is one.

## Existing things {#existing}

Code often uses something that was made elsewhere, such as a network owned by another team. It is drawn with `(existing)` after its name. It appears only if something in the diagram uses it.

## Repeats {#repeats}

Ten copies of one machine say no more than one does. Things made by the same block, or replicas of one workload, are one node with a number: `worker ×3`. If the number can't be known from the code, it is `×N`.

Repeats that stand in different places, or that join to different things, are drawn separately.

## Names {#names}

A label is the name the thing will really have, if the code gives it. If the name depends on a value that isn't known, the label is the name used in the code.

## Where next

[Keeping a diagram up to date](/learn/keeping-up-to-date) is about the second import, and all those after it.
