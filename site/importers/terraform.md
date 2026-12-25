# Terraform

Draws the Azure resources in a folder of Terraform, nested by subscription, resource group, network and subnet.

<<< @/examples/out/terraform.sh

<Diagram name="terraform" label="A subscription holding a resource group, which holds a network with three subnets, a key vault, a DNS zone, a search service and a storage account" />

:::: details The Terraform for this diagram
::: code-group
<<< @/examples/terraform/shop/main.tf{hcl}
<<< @/examples/terraform/shop/variables.tf{hcl}
<<< @/examples/terraform/shop/modules/worker/main.tf{hcl} [modules/worker/main.tf]
:::
::::

::: details The diagram as text
<<< @/examples/out/terraform.mariner{mariner}
:::

It says what it drew and what it left out:

<<< @/examples/out/terraform.txt{txt}

Terraform itself isn't used, and doesn't need to be installed. The files are read directly, so there is no login, no `terraform init` and no plan.

## The folder to give it

Give it the folder you run `terraform` in:

```sh
mariner-import terraform ./infra -o infra.mariner
```

Or give it a parent folder. It finds each [root](/learn/what-an-import-is#root) and draws them side by side.

| A folder | Is drawn |
|---|---|
| used by another as a module | inside the root that uses it, not by itself |
| with a provider, a backend or a `terraform.tfvars` | as a root |
| with none of those three, beside others that have one | not at all |
| with none of those three, and no other folder has one | as a root |
| called `examples`, `tests` or `fixtures`, or starting with a dot | not at all |

If the wrong folders are drawn, name the right ones with [`--root`](/reference/command#root). Folders that would be skipped can be named too:

<<< @/examples/out/terraform-root.sh

## Give it your variables {#variables}

Names often depend on variables. In the diagram above, the web app is called `shop`, because `app-shop-${var.environment}` can't be worked out. That is the name of its block. Give the importer the values, and it uses the real names:

<<< @/examples/out/terraform-var-file.sh

::: code-group
<<< @/examples/terraform/shop/production.tfvars{hcl}
<<< @/examples/out/terraform-var-file.mariner{mariner} [production.mariner]
:::

The web app is now `app-shop-production`, and there are five workers.

Values are taken in this order, and the last one wins:

1. the variable's `default`
2. `terraform.tfvars`
3. files ending in `.auto.tfvars`, in order of name
4. [`--var-file`](#var-file)
5. [`--var`](#var)

A variable marked `sensitive` always counts as unknown, even if you give it a value, so that it can't end up in a label. Environment variables such as `TF_VAR_environment` aren't read.

## Options

These are only for Terraform. [The other options](/reference/command#every-import-type) work with every importer.

### `--var-file` {#var-file}

Reads variables from a file. It can be given more than once, and a later file wins over an earlier one.

```sh
mariner-import terraform infra --var-file infra/common.tfvars --var-file infra/production.tfvars -o infra.mariner
```

The path is from the folder you are in, not from the folder being imported. The same file is used for every root.

### `--var` {#var}

Sets one variable, as `name=value`. It can be given more than once.

<<< @/examples/out/terraform-var.sh

A list, a map or an object is written as Terraform writes it. Quote it, so that the shell leaves it alone:

```sh
mariner-import terraform infra --var 'regions=["uksouth","ukwest"]' -o infra.mariner
```

::: warning
A name that no root has a variable for is ignored without a message. If `--var` seems to do nothing, check the spelling.
:::

### `--all-links` with Terraform {#all-links}

Draws the [hidden links](/learn/what-is-drawn#hidden-links): permissions, security groups and private DNS.

<<< @/examples/out/terraform-all-links.sh

<Diagram name="terraform-all-links" label="The same diagram, with links to the key vault and the private DNS zone as well" />

A permission link is labelled with its role, such as `Key Vault Secrets User`. It is worth it for a small root, or for a diagram about access. In a large one these links outnumber the rest.

### `--all` with Terraform {#all}

Draws the [plumbing](/learn/what-is-drawn#plumbing) as rectangles, and every link. Use it to find out why something is missing, more than to make a diagram to keep.

<<< @/examples/out/terraform-all.sh

::: details The summary
<<< @/examples/out/terraform-all.txt{txt}
:::

## What is drawn {#drawn}

| In Terraform | In the diagram |
|---|---|
| each `azurerm` provider that is used | a subscription, with the provider's alias if it has one |
| resource groups, virtual networks, subnets | platforms, one inside the other |
| a resource with [a type Mariner knows](/reference/azure-types) | an object of that type |
| another resource with a location and a resource group | a [plain shape](/learn/what-is-drawn#plain-shapes) that says what it is |
| a `data` block that something uses | the same as a resource, with `(existing)` after its name |
| a resource group or network that is only named | a platform, with `(existing)` after its name |
| `count` and `for_each` | [one node with a number](/learn/what-is-drawn#repeats), or several if they stand in different places |
| `count = 0` | nothing |
| `azapi_resource` | the same as the `azurerm` resource, for common types |

### Where things stand

Something stands in a subnet if it names one, if its network interface does, or if an association puts it there. If not, it stands in its resource group.

### What is joined

A link is drawn when one resource refers to another, by its id, name, address or key. It goes from what calls to what is called: from a gateway to an app, and from an app to a database.

Role assignments, network interfaces and associations are followed to the things they join. A peering is a link between two networks.

## Modules

| A module that is | Is drawn |
|---|---|
| in a local folder | as what it makes |
| remote, and fetched by `terraform init` | as what it makes |
| remote, and an [Azure Verified Module](/reference/azure-types#verified-modules) | as the main thing it makes, fetched or not |
| remote, not fetched, and given a place such as a resource group | as a rectangle that says `Module` |
| remote, not fetched, and given no place | not at all |

A module that isn't on disk gives a warning. Run `terraform init` in the root to fetch it. That needs access to where the module is kept, and `terraform init -backend=false` avoids needing your state.

## Several roots

<<< @/examples/out/terraform-environments.sh

<Diagram name="terraform-environments" label="Two zones, network and shop, with a peering link between the network in each" />

Something in one root is joined to something in another when:

- a `terraform_remote_state` block reads the other root's state, and its settings are the same as the other's backend
- a `data` block has the same type, name and resource group as a resource in the other

Both need values that are known, so give the importer your [variables](#variables). A near match is never guessed at.

## When the code moves something

A resource's address is how an update recognises it. If you rename a block or put it in a module, add a [`moved` block](https://developer.hashicorp.com/terraform/language/modules/develop/refactoring), as you would for Terraform. Without one, your changes to that node [are lost](/learn/keeping-up-to-date#renames).

## What it can and can't do {#limits}

| It can | It can't |
|---|---|
| read `.tf` files | read `.tf.json` files, Terragrunt, plans or state |
| draw `azurerm` resources, and common `azapi` ones | draw AWS or Google Cloud yet, and says how many it left out |
| work out locals, conditions, `for` expressions, `dynamic` blocks and common functions | work out every function: `templatefile`, `cidrsubnet` and `jsondecode` give an unknown value |
| read values from variable files | read values that exist only after an apply, or in `TF_VAR_` variables |
| follow modules on disk | download modules |
| draw what the code says | show drift, or anything made outside Terraform |

An unknown value never stops an import. The importer uses the block's own name, or `×N`, and carries on. A file that isn't valid Terraform does stop it, and the message names the file.
