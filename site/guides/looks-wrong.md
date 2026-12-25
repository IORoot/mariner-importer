# Fix a diagram that looks wrong

The import worked, but the diagram isn't what you expected. Find what you see below. If the import stopped with a message, see [Messages](/reference/messages).

## Something is missing

Read the [summary](/learn/what-an-import-is#summary) first. Under *Not drawn* it counts what was left out.

| What is missing | Why | What to do |
|---|---|---|
| a type listed under *Not drawn* | it is [plumbing](/learn/what-is-drawn#plumbing) | use [`--all`](/reference/command#all) |
| a Compose service | it is behind a profile | use [`--profile`](/importers/docker-compose#profile) |
| part of a Helm chart | the chart's own values turn it off | use [`--values`](/importers/helm#values) |
| a whole folder | it isn't seen as a [root](/learn/what-an-import-is#root) | name it with [`--root`](/reference/command#root) |
| a Terraform module | it isn't on disk | run `terraform init`, then import again |
| something from AWS or Google Cloud | not supported yet | |
| something under *Still left out* | it was deleted from the diagram | [bring it back](/learn/keeping-up-to-date#deleting) |

## A link is missing

| Why | What to do |
|---|---|
| it is a [hidden link](/learn/what-is-drawn#hidden-links), counted in the summary | use [`--all-links`](/reference/command#all-links) |
| the address comes from a variable with no value | give the [variables](/importers/terraform#variables), or put them in `.env` for Compose |
| the address is in a Kubernetes Secret, a program's code or a proxy's own file | add the link by hand |
| two Kubernetes workloads are in different namespaces and the setting has only a short name | that wouldn't work in the cluster either; check the namespace, and [`--namespace`](/importers/kubernetes#namespace) |
| the setting doesn't sound like an address, such as `BACKEND: api` | add the link by hand, or give the address a port, such as `api:8080` |

A link you add by hand is kept:

```mariner
api --> payments : charges
```

## A name is wrong

A label such as `shop`, where you expected `app-shop-production`, is the name of the block in the code. The real name depends on something unknown. [Give it your variables](/importers/terraform#variables), or change the label in the diagram.

## There is a grey box

Mariner has no drawing for that type. The box is a [plain shape](/learn/what-is-drawn#plain-shapes). You can change its type to one that is close, from the [entity types](https://ioroot.github.io/mariner-docs/syntax/entity-types), and an update keeps your choice.

## A database is drawn as a container

Its image isn't one the importer [knows](/reference/container-images). Change the type of the node in the diagram, from `container` to `database`.

## There are too many lines

See [Make a large diagram readable](/guides/large-diagrams).

## Your changes have gone

Your changes to a node go when the node itself is removed. That happens if it was [renamed in the code](/learn/keeping-up-to-date#renames), or if the diagram was imported with [a different command](/learn/keeping-up-to-date#one-import). Get the diagram and its import record back from version control, both from the same commit, and import with the first command.
