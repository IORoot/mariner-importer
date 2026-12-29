# Changelog

## Unreleased

Built with Mariner.js 0.8.1.

### Changes

- Updates Mariner.js to 0.8.1.

## 0.2.1 (2026-12-28)

Lays out and checks diagrams with Mariner.js 0.8.0.

Built with Mariner.js 0.8.0.

### Changes

- Updates Mariner.js to 0.8.0.

## 0.2.0 (2026-12-28)

The importer can now be installed from npm, and reads Azure as it is running.

Built with Mariner.js 0.7.1.

### New features

- Installs from npm, as the `mariner-import` command and the `mariner-importer` library.
- Draws Azure public IPs, network interfaces, route tables, availability sets, App Service plans, MySQL flexible servers, Recovery Services vaults, query packs and security group rules as Mariner's own objects, and each network security group as a platform.
- Fetches Azure results that come in several pages: `commands.sh` is rewritten with the commands for the rest until everything is read, and `--partial` draws what there is.
- Writes read-only `az` commands for you to run against Azure, with `azure --commands`. The importer never runs `az`.
- Draws the results of those commands with `azure <folder>`: subscriptions, resource groups, networks and subnets, with each thing where it stands.
- Joins what is drawn from Azure with links, such as peerings, back ends, private endpoints and disks, and ends each summary with what the commands can't show.
- Updates an Azure diagram, keeping your changes. Only what has really gone from Azure is removed, not what wasn't read, and nothing already there moves.
- Shows which Azure apps and virtual machines may use which services, from their role assignments, with `--all-links`.
- Draws part of an Azure folder, with `--types`, `--resource-group` and `--subscription` or by unticking from a list, and draws a fitting chosen by name.
- Arranges a new Azure diagram to be read across: each virtual machine in a row with its network interface, public IP, disks and extensions, other parts beside what they belong to, and a row for each type of everything else.
- Lists each Azure network security group's rules on it, with allow or deny, ports, direction, priority and name. The diagram then shows open ports; write the commands again to get the rules.
- Joins an Azure security group rule to each virtual machine it names by its private address, with a green arrow to allow or a red one to deny, and stands it in that machine's row.
- Joins a security group rule that names an Azure virtual machine's public address too; write the commands again to get the addresses.
- Draws a grey line from each Azure network security group to the virtual machines it guards, without `--all-links`, and stands the group on the left of the networks.
- Draws each Azure web application firewall policy with its custom rules and managed rule sets, joined to its Application Gateway, and takes `waf` in `--types`.
- Draws the links from a virtual machine to its parts in a new Azure diagram as one blue line below its row, with a fork to each.
- Joins an Azure Application Gateway to the Key Vault that holds its certificates, with a purple arrow. Only the vault's name is asked for; write the commands again to get it.
- Groups an Azure diagram by resource group instead of by network, with `--group-by resource-group`, and moves what is there when you change it.

### Bug fixes

- Keeps your edits when a Terraform `moved` block names an instance, or is inside a module with `for_each`.
- Keeps your edits when a `for_each` block spreads to a second resource group or subnet.
- Refuses a Terraform folder with no resources or modules, instead of emptying the diagram.
- Changes the icon when an image is swapped for another of the same kind, such as Postgres for MySQL.
- Draws loose Kubernetes manifests apart from a kustomization in the folder above, as "Other manifests".
- No longer takes one Azure resource for another of a similar type, such as a public DNS zone for a private one.

### Changes

- Updates Mariner.js to 0.7.1.
- Draws the diagrams on the docs site live, so they can be panned, zoomed and rotated, instead of showing pictures.
- Set mariner-js to 0.5.0 and add the update workflow.

## 0.1.0 (2026-12-24)

Built with Mariner.js 0.4.1.

The first version: diagrams from Terraform, Docker Compose and Kubernetes.

### New features

- Imports Azure Terraform, without running it.
- Imports Docker Compose projects, as `docker compose up` would read them.
- Imports Kubernetes manifests in YAML or JSON, Helm charts and Kustomize overlays, with no cluster or network.
- Updates a diagram in place when the code changes, and keeps your own edits.
- Draws several Terraform roots, Compose projects or charts side by side in one diagram.
- Leaves out the links that bury everything else, unless `--all-links` is given.
- Takes one file in place of a folder, except for Terraform.

### Bug fixes

- Edits are kept when a second project joins the diagram.
- A mistake made by hand in a diagram is reported without a stack trace.

### Changes

- Uses mariner-js 0.4.1.
