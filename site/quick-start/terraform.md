# Terraform quick start

Turn a folder of Azure Terraform into a diagram. It assumes you have [installed](/quick-start/install) the command.

## Import a folder

Go to the folder you run `terraform` in, and import it:

<<< @/examples/out/first-terraform.sh

There is no need for `terraform init`, a plan or a login. To try it without your own code, save this as `main.tf` in an empty folder:

::: details main.tf
<<< @/examples/first-terraform/main.tf{hcl}
:::

It says what it drew and what it left out:

<<< @/examples/out/first-terraform.txt{txt}

## What you get

Two files. `shop.mariner` is the diagram, as text:

<<< @/examples/out/first-terraform.mariner{mariner}

`shop.mariner.import.json` is its [import record](/learn/keeping-up-to-date#import-record). Keep the two together, and commit both.

## Look at it

Open the [Mariner playground](https://ioroot.github.io/mariner-docs/playground/), start a new diagram, and paste in the text of `shop.mariner`.

<Diagram name="first-terraform" label="A web app in a subnet, joined to a PostgreSQL database in the same resource group" />

## Update it

Run the same command after the code changes. Your own edits to `shop.mariner` [are kept](/learn/keeping-up-to-date#your-changes).

## If the names look wrong

A name that depends on a variable with no value is replaced by the name of its block. Give it your variables:

```sh
mariner-import terraform . --var-file production.tfvars -o shop.mariner
```

## Next

[Terraform](/importers/terraform) covers every option, what is read, and what can't be.
