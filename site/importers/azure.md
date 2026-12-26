# Azure

Draws what is running in Azure, from the results of commands that you run. The importer writes the commands and reads what they return. It never runs `az`, never contacts Azure and asks for no login.

## Draw it {#draw}

```sh
mariner-import azure --commands ./azure
```

Read `azure/commands.sh`, then run it where `az` is logged in: `sh azure/commands.sh`. [`--commands`](/reference/command#commands) says what it does. Then:

```sh
mariner-import azure ./azure -o live.mariner
```

The folder can be made on one machine, run on another, such as Azure Cloud Shell, and copied back. Keep it out of a repository: it holds names, ids and network details. The [import record](/learn/keeping-up-to-date#import-record) holds resource ids too, which include subscription ids.

## Draw part of it {#part}

A folder can be drawn in part. At a terminal, the importer lists the types and resource groups in the results, each with how many it has, all ticked:

```txt
Types
  1 [x] microsoft.compute/virtualmachines (2)
  2 [x] microsoft.storage/storageaccounts (3)
Resource groups
  3 [x] rg-shop (5)
Numbers to untick or tick, or Enter to draw:
```

Give the numbers to untick, or to tick again, then press Enter on an empty line. Ctrl-C or Ctrl-D leaves without drawing. Without a terminal, as in CI, everything is drawn and nothing is asked.

To say it instead, and be asked nothing, give [`--types`](/reference/command#types), [`--resource-group`](/reference/command#resource-group) or [`--subscription`](/reference/command#subscription):

```sh
mariner-import azure ./azure --types vm,nsg --resource-group shop-rg -o live.mariner
```

What isn't chosen still places what is, so a virtual machine stays in its subnet. Choosing a fitting by name draws it: `--types nic`, or `--types microsoft.network/publicipaddresses`.

Choosing fewer parts than last time [removes nothing](#again) from a diagram. It is not remembered, so give the options again, or untick the same, to leave the same things out of what is new.

## Group by resource group {#group-by}

The diagram shows what is in which network. To see who owns what instead:

```sh
mariner-import azure ./azure --group-by resource-group -o live.mariner
```

Everything but subnets then stands in its own resource group. What would have stood in a subnet is joined to it by a link, `---`. A NAT gateway, and a bastion that names only its network, stand in their resource group too.

The [import record](/learn/keeping-up-to-date#import-record) remembers the choice, so an update doesn't need the option. Give the other one, [`--group-by`](/reference/command#group-by) `network` or `resource-group`, and the update moves things to match, the one time that [something already there moves](#again). Your own changes are kept:

- what you moved to another platform, or placed with `at:`, stays where you put it
- a link of this kind that you deleted stays deleted
- nothing that wasn't read is removed. If what says which subnet a thing is in wasn't read, moving to `resource-group` leaves it in its subnet until an import that reads it. Moving to `network` leaves it in its resource group, with its link

## Import again {#again}

```sh
sh azure/commands.sh
mariner-import azure ./azure -o live.mariner --dry-run
mariner-import azure ./azure -o live.mariner
```

[Your changes are kept](/learn/keeping-up-to-date#update), as with any import. Azure differs in two ways.

**Only what has really gone is removed.** Something leaves the diagram if a command that finished would have returned it, and didn't. So it stays if:

- its command was skipped, or its file is missing, empty or broken
- the commands were written for other types, resource groups or subscriptions, or the import [chose only part](#part) of the results
- nothing at all came back from its subscription, as happens with the wrong login. So an emptied subscription stays until you delete it from the diagram
- it is a group, network or subnet that something staying stands in
- there is no `plan.json`, which says what was asked for. Then nothing is removed

The summary counts what was kept for not being read. A link is only removed or changed by an import of everything: all the commands, not narrowed, each one finished, with nothing left out of the results. Otherwise it goes only if one of its ends does.

**Nothing moves**, unless you [change the grouping](#group-by). A node in a grid stays in its place when the one it was placed beside is removed. A node stays where it is, even if Azure now has it elsewhere, unless the platform it was on has gone. A virtual machine first drawn without its network interface stays in its resource group. To draw it where it now is, delete the node, [bring it back](/learn/keeping-up-to-date#deleting) and import again.

::: warning
Azure leaves out what you have no permission to read, without saying so, which looks the same as deletion. The summary lists everything removed. Use [`--dry-run`](/reference/command#dry-run) to see it first.
:::

## What is drawn {#drawn}

| In Azure | Drawn as |
|---|---|
| subscriptions, resource groups, virtual networks, subnets | platforms, each in the one before |
| a virtual machine, scale set, gateway, load balancer, private endpoint or app with VNet integration | an object in its subnet, even if that is in another resource group. A virtual machine is found there through its network interface |
| a bastion, firewall, AKS cluster, container app environment, API Management service, Redis cache, SQL managed instance or PostgreSQL flexible server | an object in its subnet, if it names one |
| a bastion that names only its virtual network, as the developer one does | in that network |
| a network security group or route table on one subnet | in that subnet. On several, or none, in its resource group |
| a NAT gateway | in its virtual network |
| anything else | in its resource group |
| a type Mariner [has no drawing for](/reference/azure-types) | a rectangle with its name and type, counted in the summary |

Fittings such as network interfaces, public IPs, route tables and extensions are counted under *Not drawn*, unless [chosen by name](#part). So is a resource group with nothing drawn in it.

## Where things stand {#arranged}

Mariner puts things with no links in one long column, so a new diagram stands them in a grid, one in each platform. What has a link, on it or on anything in it, is placed by Mariner, and the grid stands below one of those. Subscriptions stand side by side.

Two linked things that Mariner puts far apart still leave a gap between them.

The grid is made once. Anything that [an update](#again) adds is placed by Mariner.

## Links {#links}

Things are joined by the ids that they hold in Azure. A fitting's ids count for what it is folded into, so a load balancer that lists a network interface is joined to that virtual machine.

| In Azure | Link |
|---|---|
| peered virtual networks | `<-->`, labelled `Peering` |
| a gateway connection | `<-->` between the two ends, labelled with its kind, such as `IPsec` |
| a load balancer or Application Gateway and its back ends | `-->` |
| a private endpoint and the service it reaches | `-->` |
| an Event Grid system topic and what raises its events | `-->` from the source, labelled `Events` |
| a virtual machine and its disks | `-->` |
| an application security group and its members | `---` |
| any other id of something drawn | the [direction](/learn/what-is-drawn#links) its type calls, as for Terraform |

Two things joined for several reasons have one link. Nothing is linked to the platform it stands in, so an app with VNet integration is shown by standing in its subnet. A subnet that a firewall rule lets in isn't a link.

An id of something that wasn't read, because you didn't choose it or skipped its command, isn't drawn. The summary counts them under *Not drawn*.

## Who may use what {#roles}

Two of the commands read role assignments, and the names of the roles. With [`--all-links`](/reference/command#all-links), an app or virtual machine gets an arrow to each thing its identity has a role on, labelled with the role. Its own identity and a shared one both count.

**They show what is allowed, not what is used.** A role nothing has used in years looks like any other, and an app that connects with a key or connection string has no arrow.

- Only the assignments of apps and services are asked for, never those of people or groups.
- A role over a whole resource group or subscription isn't drawn, as it would join everything in it. These are counted.
- A role of an identity that nothing drawn holds, such as a deployment pipeline's, is counted too.
- AKS pulls images with its kubelet identity, which isn't matched.
- Results from commands written before these two were added still import. Write the commands again to get the roles.

## Hidden links {#all-links}

Permission links, those of [roles](#roles), network security group links and private DNS links are [hidden and counted](/learn/what-is-drawn#hidden-links). [`--all-links`](/reference/command#all-links) draws them. So does choosing `nsg` by name, with [`--types`](/reference/command#types), for those of security groups.

## What the commands can't show {#cant-show}

A missing link doesn't mean that two things aren't connected. Every summary ends by saying what can't be seen:

- What an app connects to, if that is only in its settings or connection strings. Those hold passwords and are never asked for. Add such a link by hand.
- What triggers what through Event Grid, where Azure Resource Graph doesn't hold the subscription.
- What is inside a service, such as queues, containers and tables.
- What runs inside a Kubernetes cluster. The [Kubernetes importer](/importers/kubernetes) draws that from its manifests.
- Whether anything really passes along a link.

An Application Gateway or load balancer back end given as an address or host name, not an id, isn't joined either.

## `--all` {#all}

Draws the fittings too, and all links.

## Results that are missing {#missing}

A file that is missing, empty or not JSON is named in the summary, and the rest is drawn. Run its command again, then import.

## Results that come in pages {#pages}

Azure gives at most 1,000 things at a time. If a file says there are more, nothing is drawn. Instead `commands.sh` is rewritten with only the commands for what is left, each with its two lines of comment:

```sh
sh azure/commands.sh
mariner-import azure azure -o live.mariner
```

Do both until the import draws. Each page is saved to a file of its own, such as `disks.2-1a2b3c4d.json`, and all of them are drawn together. Keep the earlier files and `plan.json` where they are.

If a page stays empty or broken, its token may have expired: [write the commands](/reference/command#commands) again with `--force` and start over.

[`--partial`](/reference/command#partial) draws what there is instead, and leaves `commands.sh` alone. The summary names the pages that are missing, and an update removes nothing because of them.

## Limits {#limits}

- What you have no permission to read is left out by Azure, without saying so.
