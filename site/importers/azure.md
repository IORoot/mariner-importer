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

## Import again {#again}

```sh
sh azure/commands.sh
mariner-import azure ./azure -o live.mariner --dry-run
mariner-import azure ./azure -o live.mariner
```

[Your changes are kept](/learn/keeping-up-to-date#update), as with any import. Azure differs in two ways.

**Only what has really gone is removed.** Something leaves the diagram if a command that finished would have returned it, and didn't. So it stays if:

- its command was skipped, or its file is missing, empty or broken
- the commands were written for other types, resource groups or subscriptions
- nothing at all came back from its subscription, as happens with the wrong login. So an emptied subscription stays until you delete it from the diagram
- it is a group, network or subnet that something staying stands in
- there is no `plan.json`, which says what was asked for. Then nothing is removed

The summary counts what was kept for not being read. A link is only removed or changed by an import of everything: all the commands, not narrowed, each one finished. Otherwise it goes only if one of its ends does.

**Nothing moves.** A node stays where it is, even if Azure now has it elsewhere, unless the platform it was on has gone. A virtual machine first drawn without its network interface stays in its resource group. To draw it where it now is, delete the node, [bring it back](/learn/keeping-up-to-date#deleting) and import again.

::: warning
Azure leaves out what you have no permission to read, without saying so, which looks the same as deletion. The summary lists everything removed. Use [`--dry-run`](/reference/command#dry-run) to see it first.
:::

## What is drawn {#drawn}

| In Azure | Drawn as |
|---|---|
| subscriptions, resource groups, virtual networks, subnets | platforms, each in the one before |
| a virtual machine, scale set, gateway, load balancer, private endpoint or app with VNet integration | an object in its subnet, even if that is in another resource group. A virtual machine is found there through its network interface |
| a bastion, firewall, AKS cluster, container app environment, API Management service, Redis cache, SQL managed instance or PostgreSQL flexible server | an object in its subnet, if it names one |
| a network security group or route table on one subnet | in that subnet. On several, or none, in its resource group |
| a NAT gateway | in its virtual network |
| anything else | in its resource group |
| a type Mariner [has no drawing for](/reference/azure-types) | a rectangle with its name and type, counted in the summary |

Fittings such as network interfaces, public IPs, route tables and extensions are counted under *Not drawn*. So is a resource group with nothing drawn in it.

There are no links yet.

## `--all` {#all}

Draws the fittings too.

## Results that are missing {#missing}

A file that is missing, empty or not JSON is named in the summary, and the rest is drawn. Run its command again, then import.

Azure gives at most 1,000 things at a time. If a file says there are more, the import stops: fetching the rest isn't built yet.

## Limits {#limits}

- `--types`, `--resource-group` and `--subscription` narrow the commands, not a folder of results.
- What you have no permission to read is left out by Azure, without saying so.
