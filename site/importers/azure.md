# Azure

Draws what is running in Azure, from the results of commands that you run. The importer writes the commands, and later reads the files they leave. It never runs `az` or contacts Azure. As with every import, it never goes online or uses credentials.

```sh
mariner-import azure --commands ./azure     # writes the commands; runs nothing
sh ./azure/commands.sh                      # you, where az is logged in
mariner-import azure ./azure -o live.mariner
```

## Get the commands {#commands}

```sh
mariner-import azure --commands ./azure
```

This writes `azure/commands.sh`, and `azure/plan.json`, which records what was asked for. Nothing else happens. To ask for less, add [`--types`](/reference/command#types), [`--resource-group`](/reference/command#resource-group) or [`--subscription`](/reference/command#subscription). Without them, it asks about every type in every subscription your login can see.

Read the script before you run it. Its `az` commands are `az account list` and `az graph query`, which only read. Each has two lines saying what it reads, and what you lose by skipping it. Delete any you don't want to run. To see the script without writing anything, add [`--dry-run`](/reference/command#dry-run):

<<< @/examples/out/azure-commands.sh

::: details The script this prints
<<< @/examples/out/azure-commands.script{sh}
:::

## Run them {#run}

You need:

- **The Azure CLI, logged in.** Use an account that has only the **Reader** role, so that nothing can be changed even by mistake.
- **Its `resource-graph` extension.** `az extension add --name resource-graph` installs it on the computer you run it on only, and changes nothing in Azure. The script doesn't install it, and tells `az` not to by itself.
- **A Unix shell**, for `sh`. On Windows, use the Bash of Azure Cloud Shell.

```sh
sh azure/commands.sh
```

Each command saves a JSON file beside the script.

### In Cloud Shell, or on another machine {#cloud-shell}

The commands don't have to run where the importer is. That machine needs `az`, not the importer.

1. Copy `commands.sh` and `plan.json` into a folder there. In Azure Cloud Shell, upload them.
2. Run `sh commands.sh` in that folder. If `az` there hasn't the extension, add it first.
3. Copy the JSON files back into your folder, beside `plan.json`. From Cloud Shell, download them.

Someone with access can do this for you, so you need no Azure account of your own.

## Import the folder {#draw}

```sh
mariner-import azure ./azure -o live.mariner
```

::: warning Keep these out of a repository
The result files hold names, ids and network details of your infrastructure, with your open ports, allowed addresses and public IP addresses. The diagram shows the open ports too, in its [rules](#rules). Don't commit the folder, and think who sees the diagram. The [import record](/learn/keeping-up-to-date#import-record) beside the diagram holds resource ids, which include **subscription ids**, so think before you commit that too, above all to a public repository.
:::

## An example {#example}

The results here are invented: a shop with two virtual machines behind a load balancer, a function app, a SQL server reached through a private endpoint, and a storage account.

<<< @/examples/out/azure.sh

<Diagram name="azure" label="A shop in one subscription: a network with two virtual machines, a load balancer in one subnet, a security group joined to the machines in it, a private endpoint and a function app in two others, and a resource group holding a SQL server and a storage account" />

::: details What it says
<<< @/examples/out/azure.txt
:::

*Ids of things that weren't read* is the app's service plan, which these commands didn't ask for. The permission link that is left out is drawn with `--all-links`:

<<< @/examples/out/azure-all-links.sh

<Diagram name="azure-all-links" label="The same shop, with an arrow from the function app to the storage account, labelled Storage Blob Data Contributor" />

:::: details The files for these diagrams
::: code-group
<<< @/examples/azure/live/plan.json
<<< @/examples/azure/live/subscriptions.json
<<< @/examples/azure/live/virtual-networks.json
<<< @/examples/azure/live/network-interfaces.json
<<< @/examples/azure/live/virtual-machines.json
<<< @/examples/azure/live/web-apps.json
<<< @/examples/azure/live/role-assignments.json
:::
::::

::: details The diagram as text
<<< @/examples/out/azure.mariner{mariner}
:::

## Options {#options}

| Option | With `--commands` | Drawing a folder |
|---|---|---|
| [`--commands <folder>`](/reference/command#commands) | writes the commands there | |
| [`--types <a,b>`](/reference/command#types) | asks only for these | [draws only these](#part) |
| [`--resource-group <name>`](/reference/command#resource-group) | asks only for these | [draws only these](#part) |
| [`--subscription <id>`](/reference/command#subscription) | asks only for these | [draws only these](#part) |
| [`--group-by <how>`](/reference/command#group-by) | refused | [what things stand in](#group-by) |
| [`--partial`](/reference/command#partial) | refused | [draws incomplete results](#pages) |
| [`--all-links`](#all-links) | refused | draws the hidden links |
| [`--all`](#all) | refused | draws the fittings and all links |
| [`-o`, `--output <file>`](/reference/command#output) | refused | the diagram to create or update |
| [`--dry-run`](/reference/command#dry-run) | prints the script | writes nothing |
| [`--force`](/reference/command#force) | replaces results that are there | replaces the diagram |

[`--root`](/reference/command#root) is refused. [Messages](/reference/messages#azure) explains what the importer says when it stops or warns.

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

What isn't chosen still places what is, so a virtual machine stays in its subnet. It isn't drawn, so `--types vm` leaves out a machine's parts. Choosing a fitting by name draws it: `--types nic`, or `--types microsoft.network/publicipaddresses`.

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

**Nothing moves**, unless you [change the grouping](#group-by). Only a new diagram is [arranged](#arranged). What an update adds is placed by Mariner, so a new virtual machine or part isn't in its row, and a platform that grows may overlap its neighbour. To have it all arranged again, use [`--force`](/reference/command#force), which redraws the diagram and loses what you changed by hand. In a diagram made before this arrangement, a node in a grid stays in its place when the one it was placed beside is removed. A node stays where it is, even if Azure now has it elsewhere, unless the platform it was on has gone. A virtual machine first drawn without its network interface stays in its resource group. To draw it where it now is, delete the node, [bring it back](/learn/keeping-up-to-date#deleting) and import again.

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
| a network security group | in its resource group, [joined to what it guards](#guards) |
| a route table on one subnet | in that subnet. On several, or none, in its resource group |
| a NAT gateway | in its virtual network. If its subnets are in none or several, in its resource group |
| anything else | in its resource group |
| a type Mariner [has no drawing for](/reference/azure-types) | a rectangle with its name and type, counted in the summary |

A **part** belongs to one other thing and is drawn beside it:

| Part | Belongs to |
|---|---|
| network interface, disk, VM extension | its virtual machine |
| public IP | the virtual machine, gateway, bastion, load balancer, firewall or NAT gateway that uses it |
| availability set | its virtual machines. It stands by the first |
| service plan | its apps. It stands by the first |

A part stands in its own resource group, not in the subnet, and is joined to what it belongs to. A link that names a part, such as a load balancer's to a network interface, goes to what the part belongs to. A route table on a subnet is drawn too. A disk on no machine, or on several, is drawn by itself.

A **fitting** that is no part, such as an unused public IP or an alert rule, is counted under *Not drawn*, unless [chosen by name](#part). So is a resource group with nothing drawn in it.

Also under *Not drawn* are [hidden links](#all-links), [roles that aren't drawn](#roles) and [ids of things that weren't read](#links).

## Where things stand {#arranged}

A new diagram is arranged by the importer:

- In a network, subnets and what stands in them are stacked, virtual machines first.
- Each virtual machine has a row: the machine, then, outside the network, its network interface, public IP, disks and extensions. The parts of other things are level with them too.
- One line runs below the row, with a fork up to each part, instead of a link to each running side by side. It is made of one link to each part, and those links are blue. A link to a part that isn't level, or to the second owner of a shared one, is routed by Mariner.
- A part in another resource group from its owner stays in its own group, as near as it can be.
- A virtual machine that several [rules name](#rule-links) has a taller row, with those rules one under another.
- In a resource group, security groups stand on the left of the networks. The one with most rules that name a virtual machine stands nearest, and starts level with the first of them. Others are level with the first thing they guard, and those level with each other stand side by side. A firewall policy is level with its gateway. A second group on one machine comes into it from above.
- A resource group that holds no virtual machine or network of its own, but a security group or policy for what is in another's, stands left of the networks, with its parts outermost.
- Everything else stands in rows below, one row for each type, the types in the order of the alphabet.
- Subscriptions stand side by side.

The arrangement is made once. Anything that [an update](#again) adds is placed by Mariner, and its links are routed by Mariner. The corners of the line stay where they are when you move one thing on it in Mariner: the forks stretch to follow a part, but the line doesn't follow the machine. They travel when both ends of a link are moved together, such as with their resource group. Dragging a stretch of the line moves only one of the links on it.

## Security group rules {#rules}

Each network security group is a platform holding one rectangle for each of its rules, in a list, highest priority first. A rule that [names a virtual machine](#rule-links) stands in that machine's row instead, in a column beside the list. A rule is labelled with allow or deny, its ports and direction, and on a second line its priority and name, such as `Allow 443 in`, `100 allow-https`. Addresses are left out, and so are the default rules that Azure adds to every group. A group that guards nothing is drawn with its rules too.

::: warning
The diagram shows which ports are open.
:::

Results made before rules were asked for draw none, and the summary says so. Write the commands again with `--commands` and [`--force`](/reference/command#force), and run them. Until then, an update keeps the rules already drawn.

### What a group guards {#guards}

Each security group has a grey line of its own, with a fork to every virtual machine it guards, whether it is attached to the machine's network interface or to its subnet. A group on a subnet with no virtual machine in it is joined to the subnet instead. As for the parts, the line is made of one link to each, and only a new diagram routes them.

### Rules that name a virtual machine {#rule-links}

A rule that names a virtual machine by one address, private or public, written alone or as `/32`, is joined to it: green if it allows, red if it denies. The arrow points to the machine when it is the destination, and from the machine when it is the source. A rule that names several machines stands once in each of their rows, or once in its list, with a link to each, if it has no rows to stand in. With more than six rules on one machine, the links that allow share one line and those that deny another. These links carry no moving traffic, so that nothing looks as if it gets past a deny rule.

- The guarded side of a rule, its destination if inbound and its source if outbound, only means a machine that the group guards.
- On the other side, a private address only means a machine in the same network as one the group guards, or in a peer of it. An address that two such machines have is taken for neither. A public address means its machine in any network.
- A public address is the one of a public IP on the machine's network interface. The command reads nothing else of it. Addresses are only used to match, and are left out of the diagram. Results made before they were asked for join by private address only, until you write the commands again with `--commands` and [`--force`](/reference/command#force), and run them.
- Ranges, service tags and application security groups give no link.

A link shows what a rule says, not what traffic gets through: priorities, and a second group on the same machine, aren't worked out. A rule whose group is in another resource group, one with virtual machines or networks of its own, stays in its list, and its link is a long one. An update doesn't move rules, so one that it adds isn't in its row until [`--force`](/reference/command#force) redraws the diagram.

## Web application firewall rules {#waf}

Each web application firewall policy of an Application Gateway is a platform joined to its gateway, or to each of them, with one link. It holds a rectangle for each custom rule, lowest priority number first, labelled such as `Block`, `20 block-bots`, and marked `(disabled)` if it is turned off. Its managed rule sets follow, such as `Managed rules`, `OWASP 3.2`. What a rule matches is left out of the diagram. [`--types waf`](/reference/command#types) asks only for these.

::: warning
The result file holds what each custom rule matches, which may be addresses, or a header value that you keep secret.
:::

A folder from before policies were asked for draws no rules for them, and the summary says so. Write the commands again with `--commands` and [`--force`](/reference/command#force), and run them.

## Links {#links}

Things are joined by the ids that they hold in Azure. The ids of a part, or of a part of something such as a database on a server, count for what it belongs to, so a load balancer that lists a network interface is joined to that virtual machine.

| In Azure | Link |
|---|---|
| peered virtual networks | `<-->`, labelled `Peering` |
| a gateway connection | `<-->` between the two ends, labelled with its kind, such as `IPsec` |
| a load balancer or Application Gateway and its back ends | `-->` |
| an Application Gateway and the Key Vault that holds its certificates | a purple `-->`, labelled `Certificates`. Only the vault's name is asked for, never a certificate |
| a private endpoint and the service it reaches | `-->` |
| an Event Grid system topic and what raises its events | `-->` from the source, labelled `Events` |
| a security group rule and a virtual machine it [names](#rule-links) | a green or red `-->` |
| a virtual machine and its disks | `-->` |
| any other part and what it belongs to | `---`, unless their types call a direction |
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
- With [`--resource-group`](/reference/command#resource-group), the roles asked for are narrowed to those groups too.

## Hidden links {#all-links}

Permission links, those of [roles](#roles), and private DNS links are [hidden and counted](/learn/what-is-drawn#hidden-links). [`--all-links`](/reference/command#all-links) draws them.

## What the commands can't show {#cant-show}

A missing link doesn't mean that two things aren't connected. Every summary ends by saying what can't be seen:

- What an app connects to, if that is only in its settings or connection strings. Those hold passwords and are never asked for. Add such a link by hand.
- What triggers what through Event Grid, where Azure Resource Graph doesn't hold the subscription.
- What is inside a service, such as queues, containers and tables.
- What runs inside a Kubernetes cluster. The [Kubernetes importer](/importers/kubernetes) draws that from its manifests.
- Whether anything really passes along a link.

An Application Gateway or load balancer back end given as an address or host name, not an id, isn't joined either.

## `--all` {#all}

Draws the fittings that are no [part](#drawn) too, and all links.

## Results that are missing {#missing}

A file that is missing, empty or not JSON is named in the summary, and the rest is drawn. Run its command again, then import.

## Results that come in pages {#pages}

Azure gives at most 1,000 things at a time. If a file says there are more, nothing is drawn. Instead `commands.sh` is rewritten with only the commands for what is left, each with its two lines of comment:

```sh
sh azure/commands.sh
mariner-import azure azure -o live.mariner
```

Do both until the import draws. If you run the commands elsewhere, copy the new `commands.sh` there each time. Each page is saved to a file of its own, such as `disks.2-1a2b3c4d.json`, and all of them are drawn together. Keep the earlier files and `plan.json` where they are.

If a page stays empty or broken, its token may have expired: [write the commands](/reference/command#commands) again with `--force` and start over.

[`--partial`](/reference/command#partial) draws what there is instead, and leaves `commands.sh` alone. The summary names the pages that are missing, and an update removes nothing because of them.

## Limits {#limits}

- What you have no permission to read is left out by Azure, without saying so.
- The diagram is what Azure said when the commands ran. Run them again to catch up.
- Traffic, metrics, costs, policies, and the permissions of people and groups aren't read.
- Nothing is compared with your Terraform. A diagram has [one import](/learn/keeping-up-to-date#one-import), so draw each to its own file.
