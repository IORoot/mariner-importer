# Live Azure import

Status: ready-for-agent, designed 2026-12-26, built

`2026-12-26-azure-readable-layout-design.md` replaces the grid, the folding of VM parts and the hiding of NSG Links described here.

Adds an import type that draws what is running in Azure, from the results of commands the user runs. The importer gives the commands and reads the files. It never runs `az` or contacts Azure. `2026-12-23-mariner-importer-design.md` still holds for everything not said here. Terms are those of Mariner's `GLOSSARY.md`.

## Problem Statement

The importer draws Azure from Terraform. Much of what runs in Azure isn't in Terraform, or no longer matches it. Drawing that means clicking through the portal by hand. Pointing a tool at live infrastructure is also frightening: it must be plain that the tool can't change anything.

## Solution

```sh
mariner-import azure --commands ./azure     # writes the commands; runs nothing
sh ./azure/commands.sh                      # the user, wherever `az` is logged in
mariner-import azure ./azure -o live.mariner
```

The first step can be narrowed, as can the last:

```sh
mariner-import azure --commands ./azure --types vm,nsg --resource-group shop-rg
```

## User Stories

### Getting the commands

1. As an operator, I want the importer to have no way to reach Azure, so that I can trust it with production.
2. As an operator, I want to be given the commands and run them myself, so that I decide what runs and when.
3. As an operator, I want every command to only read, so that nothing in Azure can change.
4. As a cautious operator, I want two lines of comment above each command, so that I know what it reads and why before I run it.
5. As a cautious operator, I want to skip any command, or run them one at a time, so that nothing surprises me.
6. As an operator, I want to ask for the commands for only some types, resource groups or subscriptions, so that I read no more than I need.
7. As an operator, I want to be told which commands only help to place or join what I chose, so that I can decide whether they are worth running.
8. As an operator, I want nothing installed on my machine without my asking, so that running the script has no side effects.
9. As a security-minded user, I want no secret asked for, shown or saved, so that the files can't leak one.
10. As someone without access, I want to send the commands to a person who has it and import what they send back, so that I never need an account.
11. As a Cloud Shell user, I want to run the script there and copy the folder back, so that I needn't install `az`.

### Importing the results

12. As an operator, I want to see which types and resource groups the results hold, with counts, and pick from them, so that I don't draw everything by accident.
13. As an operator, I want to draw only some types or resource groups with options, so that I can repeat it without answering questions.
14. As an operator with a large subscription, I want to be told when results are incomplete and given the commands for the rest, so that I don't take part of it for the whole.
15. As an operator in a hurry, I want to draw incomplete results anyway, so that I can see something now.
16. As an operator, I want a missing or broken file named, so that I know which command to run again.
17. As someone who automates, I want to import a folder without a terminal, so that it works in CI.

### Reading the diagram

18. As a reader, I want things nested as Azure nests them, so that I can see what is in which network.
19. As a reader, I want several subscriptions side by side, so that I see everything in one diagram.
20. As a reader, I want a VM in its subnet even when its resource group is not the VNet's, so that I can see what can reach what.
21. As a reader who thinks in resource groups, I want to group by them instead, so that I can see who owns what.
22. As a reader, I want application security groups joined to their members, so that I can see them across subnets.
23. As a reader, I want things joined where Azure joins them, so that I can follow traffic and dependencies.
24. As a reader, I want to see which apps may use which services, when I ask, so that I can check permissions.
25. As a reader, I want Links that everything would have hidden and counted, so that they don't bury the rest.
26. As a reader, I want NSG Links drawn when I pick NSGs by name, so that the choice shows something useful.
27. As a reader, I want things that aren't joined to anything in a grid, so that a large subscription isn't one long strip.
28. As a reader, I want types Mariner doesn't know drawn as plain shapes and listed, so that nothing is missing without my knowing.
29. As a reader, I want fittings such as network interfaces folded into what they belong to, and drawn if I ask, so that the diagram stays readable.
30. As a reader, I want to be told what the commands can't show, so that I don't take a missing Link for no connection.

### Importing again

31. As an author, I want my labels, positions, deletions and additions kept, so that I can finish the diagram by hand.
32. As an author, I want nothing removed because I chose fewer parts, skipped a command or lost a file, so that an update is safe.
33. As an author, I want what is really gone from Azure removed, so that the diagram stays true.
34. As an author, I want to see what an update would remove before it does, so that I can tell a deletion from lost access.
35. As an author, I want nothing already there to move, so that the diagram stays familiar.

## Implementation Decisions

### Never running `az`

- The importer has no code that starts `az`, and none that contacts Azure. This isn't a setting, and there is no option to turn it on.
- It never asks for a login, token or password, and never looks for one.

### The commands

- `--commands <folder>` writes two files:
  - `commands.sh`: one command for each kind of thing the importer knows, and one for every other type, each saving to its own JSON file beside the script. It is short and plain enough to read first. Any line can be deleted, or copied and run by hand.
  - `plan.json`: what each file was asked for, so that the importer knows what a missing one would have held.
- Every command in `commands.sh` has exactly two lines of comment above it, in plain English. The first says what it reads from Azure. The second says what the diagram uses it for, and what is lost by skipping it. This holds for the commands written for further pages too. For example:

  ```sh
  # Reads your virtual machines: their names, resource groups and network interfaces.
  # Used to draw each VM. Skip it and no VMs appear in the diagram.
  az graph query --graph-query '…' --first 1000 --output json > virtual-machines.json
  ```

- A folder that already holds results is refused unless `--force` is given, so that they aren't mixed with new ones.
- Only two commands are ever written, and both only read:

  | Command | Gives |
  |---|---|
  | `az account list --query <id and name> --output json` | The subscriptions the user can see, without the user's own name or email |
  | `az graph query --graph-query <query> [--subscriptions <ids>] --first 1000 [--skip-token <token>] --output json` | Everything else, from Azure Resource Graph |

- "Any `list` or `show`", from the first discussion, was too loose: some of those return secrets, such as `az keyvault secret show`.
- Queries are fixed text in the importer. The user's choices go in only as values: subscriptions must be GUIDs, types must look like Azure types or be a known short name (`vm`, `nsg`), and resource group names and skip tokens are checked and quoted, for both the query and the shell.
- They cover every subscription the user can see and every type, unless `--subscription`, `--types` or `--resource-group` narrow them. What is needed only to place or join the chosen types, such as network interfaces and VNets for VMs, gets commands of its own, and their second comment says so. Skip those and a VM stands in its resource group.
- `az graph` is an extension that `az` may install by itself on first use. The script turns that off, and a comment gives the command that installs it: `az extension add --name resource-graph`.
- The documentation recommends an account with only the Reader role, which guards against anything run by mistake.

### Reading the results

- `mariner-import azure <folder>` reads what the commands left. The folder can be made on one machine, run on another, such as Azure Cloud Shell, and copied back.
- `--types`, `--resource-group` and `--subscription` narrow it again. With a terminal, and none of them given, the importer lists the types and resource groups in the files with counts, all ticked, and the user unticks what they don't want. Without a terminal it draws everything, so it also works in CI.
- Resource Graph gives at most 1,000 things at a time. If a file says there is more, the importer rewrites `commands.sh` with only the commands for what is left, says so, and draws nothing until they have been run. `--partial` draws what there is.
- A file that is missing, empty or not JSON counts as not read, and the summary names it. Nothing is removed from a diagram because of it: see Updating.

### What is asked for

- Queries name the fields they want: id, name, type, location, and those that place or join a known type. Tags, app settings, environment variables, custom data and connection strings are never asked for.
- For a type the importer doesn't know, only the Azure ids inside its properties are wanted, as they are what joins it to others. If Resource Graph can't pick those out within the query, such types are drawn without Links rather than fetching all their properties.
- Result files hold names, ids and network details of the infrastructure. The documentation says to keep them out of a repository.
- The import record holds Azure resource ids, which include subscription ids. The documentation says so, as people commit it.

### Nesting

- `azure-subscription` holds `azure-resource-group`, which holds `azure-vnet`, which holds `azure-subnet`. These are the Platforms Mariner has. Subscriptions stand side by side.
- Something in a subnet, by itself or through its network interface, stands there, even if its resource group isn't the VNet's. Anything else stands in its resource group.
- An NSG on one subnet stands in it. On several, or on none, it stands in its resource group. The same goes for route tables when drawn.
- An application security group can cover several subnets, so it is never a Platform. It is a plain shape in its resource group, joined to its members.
- `--group-by resource-group` stands everything but subnets in its own resource group, and joins it to its subnet instead. The default is `network`. The record remembers it, so that an update doesn't rearrange everything.

### What is drawn

- Every type is read, unless not chosen. Known types get their Entity type and Icon from the tables the Terraform import has, which move to where both can use them. Others are rectangles labelled with their name and type, and are counted in the summary.
- Fittings such as network interfaces, public IPs, extensions and route tables are folded into what they belong to and counted under "Not drawn", as in the Terraform import. `--all` draws them. Choosing such a type by name draws it too.

### Links

- They come from the ids resources hold: peerings, gateway connections, load balancer and Application Gateway backends, private endpoints, scale sets, VNet integration, disks, Event Grid, and any other id of something drawn.
- Direction follows the ranks the Terraform import uses: gateways call apps, and apps call services.
- NSG and private DNS Links stay behind `--all-links`, and are counted. If the user picks `nsg` by name, NSG Links are drawn.
- **Role assignments** say which app or VM may use which service. They are read with `az graph query`, from its `authorizationresources` table, in two commands: the assignments, and the names of the roles.
  - An assignment is matched to what holds that identity, its own or a shared one, and drawn as an arrow to what it may use, labelled with the role.
  - Only those of apps and services are asked for, never those of people or groups.
  - One that covers a whole resource group or subscription isn't drawn, as it would join everything in it. These are counted.
  - They are permission links, so they stay behind `--all-links` and are counted, as in the Terraform import. They say what is allowed, not what is used.
- An id for something that wasn't read isn't drawn. The summary says how many there were.

### What can't be seen

Resource Graph holds most of Azure, not all of it. A missing Link mustn't be taken to mean that two things aren't connected, so the summary of every import ends with a short note of what the commands can't show:

- What an app connects to, if that is only in its settings or connection strings. Those hold passwords and are never asked for. The author can draw such a Link, and it is kept.
- What triggers what through Event Grid, where Resource Graph doesn't hold the subscription.
- What is inside a service, such as queues, containers and tables.
- What runs inside a Kubernetes cluster. The Kubernetes import draws that from its manifests.
- Whether anything really passes along a Link.

The importer's page in the documentation says the same at more length. If one of these turns out to matter, it is met with one more exact command, never with a looser rule.

### Arranging

- Mariner always lays out left to right by Links. Things with no Links go in a single column: twelve in a resource group measured 18 wide and 172 deep.
- So siblings that have no Links, nor anything on them with one, go in a roughly square grid, written with `right-of`, `below` and `gap`. Linked siblings are left to Mariner. An imported Node gains a `below` beside its `rightOf`.
- Platforms differ in size, so rows are spaced by sizes from a parse without Links, which is quick. An unlinked Platform's size doesn't depend on them.
- Only a new diagram gets a grid. On an update, new things are placed by Mariner and nothing already there moves.
- Only this import does it. The others may follow once it has proved itself.

### Updating

- A Node's key is its Azure id in lower case, as Azure isn't consistent about case.
- **Not read isn't the same as gone.** An update removes something only if a query that finished would have returned it. Whatever is outside the chosen types, groups or subscriptions, or behind a command that was skipped or failed, stays as it was. The infrastructure structure therefore gains a way to say what was not read, which the other import types leave out.
- Resource Graph leaves out what the user has no permission to read, without saying so. Losing access to part of a subscription therefore looks like deletion. If an update would remove things, the summary lists them, and `--dry-run` shows them first.

### The command

| Option | Does |
|---|---|
| `--commands <folder>` | Write the commands for the user to run |
| `--subscription <id>` | Only this one; repeatable |
| `--types <a,b>` | Only these types |
| `--resource-group <name>` | Only this one; repeatable |
| `--group-by <network\|resource-group>` | What things stand in |
| `--partial` | Draw a folder whose results aren't all there |

`azure` needs either a folder of results or `--commands`. `--output`, `--all`, `--all-links`, `--dry-run` and `--force` work as they do now; `--root` is refused.

### In the code

- A new Azure import type holds it: writing the commands, reading the results, picking, and drawing. It produces the existing infrastructure structure, with `azure` as a new import type.
- Drawing is separate from the Terraform import's. That works on Terraform references, modules and `data` blocks, none of which exist here. The type tables and ranks are shared.
- Picking uses Node's `readline`. No dependency is added.
- The help, the README and the documentation say an import never goes online or uses credentials. That stays true, `azure` included. A page for the importer, its options and its messages is added.

## Testing Decisions

- One seam, the one there is, the public library: a folder of results in and Mariner text out. The commands are the other output, checked as text. Every result goes through Mariner's own `parse`. Tests say what a person would see, not how it was worked out. The existing Terraform and Compose tests are the pattern. No test runs `az` or `commands.sh`.
- Fixtures are written by hand with invented names and ids, never copied from a real subscription. They cover hub and spoke networks, a VM in another resource group from its VNet, an ASG over two subnets, an NSG on several, an unknown type, two pages of results, and ids that differ only in case.
- Updates: choosing fewer parts, a skipped command, an empty or broken file, and a resource that has really gone.
- Commands: every one written is one of the two allowed, with every option and combination of options. Names with quotes, spaces and shell characters stay values. Each command has its two lines of comment, further pages included.
- Nothing in the new import type imports what could start a program or open a connection.
- Results with more to come: the rewritten commands ask only for what is left.
- Role assignments: an app's own identity, a shared one, a whole resource group, and hidden without `--all-links`. The summary has the note of what can't be seen.
- Grids: unlinked things aren't in one column, and nothing overlaps.
- `pnpm samples` must give the same Terraform diagrams after the type tables move.
- The author tries it on a real subscription, with a Reader account.

This can't prove what a real subscription returns, or that a diagram is complete.

## Out of Scope

- AWS and Google Cloud.
- Running `az` for the user, in any mode. It was designed first and dropped: the user wants the two kept apart.
- Traffic, metrics, costs and policies, and the permissions of people and groups.
- Comparing live Azure with Terraform.
- A PowerShell version of `commands.sh`. It needs a Unix shell, such as Cloud Shell. Results can be read anywhere.
- Changing anything in Azure, ever.

## Further Notes

### To prove first

Tried on a real subscription. No data from it is recorded here.

Settled:

- `az graph query` prints an object with `data` (the rows), `count`, `total_records` and `skip_token`, which is `null` when there is no more. `az account list` prints a plain array.
- A query can pick ids out of a type's properties with `extract_all`. A thing with none has `null`, not an empty array.
- Subnets and peerings come within their VNet's `properties`.
- `commands.sh` ran to the end, with a file for every command. A kind with nothing has no rows.

Still to prove:

1. That `AZURE_EXTENSION_USE_DYNAMIC_INSTALL=no` stops the extension being installed. It was installed by hand first, so this wasn't exercised.
2. That `commands.sh` runs as written in Azure Cloud Shell, if it wasn't what was used.
3. That a skip token fetches the next page. No query had more than 1,000 rows.
4. That role assignments give the identity, scope and role needed to match them, and can be limited to apps and services. Their commands are written, and tested only against invented results.
