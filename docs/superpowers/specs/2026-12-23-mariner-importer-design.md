# Mariner importer

Status: agreed 2026-12-23

Terms are those of Mariner's `GLOSSARY.md` (Source, Node, Object, Platform, Link, Entity type).

## Problem

A Terraform repository already says what infrastructure exists and how it fits together, but drawing it in Mariner means writing the Source by hand, and again whenever the Terraform changes.

## Solution

A TypeScript library and a thin command that read a folder of Terraform and write a `.mariner` file, then update that file when run again without losing hand edits. Terraform is the first import type; the design leaves room for others.

```sh
mariner-import terraform ./infra -o infra.mariner
```

## Scope

**Version one:** Azure (`azurerm`, some `azapi`) from raw `.tf` files; library and command; create and update; several roots in one diagram; rectangles for what Mariner has no type for.

**Later, in order:** Docker Compose and Kubernetes (see `2026-12-23-compose-and-kubernetes-import-design.md`), AWS, Google Cloud, `terraform show -json` plan or state.

**Not included:** a playground button, live cloud access, AI, publishing to npm. The package stays `private` until it has worked on several real repositories; it is MIT.

## Decisions

### Reading

- Reads files only. It never runs Terraform, uses credentials or downloads anything.
- `@cdktn/hcl2json` turns files into JSON. Expressions are left in it as text, so the importer has its own evaluator.
- The evaluator is partial. A value is known or unknown, and either way remembers which resources it came from, through locals, variables and module inputs and outputs. That is how `module.network.subnet_ids["app"]` finds its subnet.
- Variables come from defaults, `terraform.tfvars`, `*.auto.tfvars`, `--var-file` and `--var`, later ones winning. A `sensitive` variable is always unknown, so it can't reach a label.
- **Modules:** local ones are followed, and remote ones that `terraform init` has already put in `.terraform/modules`. An Azure Verified Module that isn't on disk is drawn as the resource its registry name says it makes. Any other is one rectangle with the module's name, unless it is given nowhere to put anything (no resource group, location or network), as helpers for names and regions are. Module boundaries aren't drawn.
- **Roots:** a folder with `.tf` files that no other folder uses as a module, and that has a sign of being run (a provider or backend block, or a tfvars file) if any folder has. All are imported unless `--root` picks. Folders called examples or tests below the given one are skipped.

### What is drawn

- Meaningful infrastructure only. Plumbing (network interfaces, associations, role assignments, secrets, rules) isn't drawn but is used to work out nesting and Links. The summary counts what was left out by type. `--all` draws it too.
- With several roots each is a `zone` named after its folder, side by side. With one there is no zone.
- **Nesting:** subscription → resource group → VNet → subnet. The network position wins over the resource group, but a thing never leaves its own root's zone: if its subnet is in another, a line joins them. There is one subscription per provider configuration used in a root.
- **Repeats:** everything is expanded when `count` or `for_each` is known. Objects from one block that land in the same Platform are then drawn once, labelled `×3`. When the number is unknown they are drawn once, labelled `×N`. `count = condition ? 1 : 0` with an unknown condition is drawn once with no number.
- **Existing resources** (`data`) are drawn, labelled `(existing)`, when something drawn uses them. If the name and resource group exactly match a resource in another root, that one is used and the line crosses the zones. The same goes for `terraform_remote_state` whose backend matches another root's. Names are never guessed at.
- **No Mariner type:** a top-level Azure resource is a `rectangle` with its product's name, and its Simple Icons icon on top if there is one. The summary lists them.

### Links

- An arrow only where a rule knows the direction: gateway or Front Door → app, private endpoint → target, app → the data, secret and messaging services it refers to, role assignments, Event Grid → its destination.
- Links that are only permissions (role assignments, access policies), and those to network security groups and private DNS zones, are left out unless `--all-links` is given: on real projects they buried the rest. The summary counts them. Two things joined for another reason too keep that Link. An existing resource joined only by one of these isn't drawn either.
- Peerings and gateway connections are drawn `<-->`.
- Any other reference between two drawn things is a plain line. References that nesting shows, and those through location, tags or names, are not drawn. Diagnostic settings are left out: they join everything to one workspace.

### Updating

The **record**, `infra.mariner.import.json` beside the diagram, is committed with it. For each imported Node and Link it holds the Terraform address, id, and the type, label and parent last written. It never holds other values.

- Terraform decides what exists. New resources are added; those gone from Terraform are removed, with the Links on them. Hand-added Nodes inside a removed Platform move out to its parent.
- The author decides everything else. A label, type or parent is updated only if it is still as the importer wrote it. Positions, colours, comments and hand-added things are untouched.
- What the author deleted stays deleted. A new thing whose Platform was deleted goes in the nearest one left.
- A `moved` block carries a Node to its new address. A Node given a new id by hand is recognised by its type and label.
- Mariner checks every result before it is written. Its `parse` also routes every Link, which takes a minute or two for 320 of them, so the check has it read the Links' syntax and lay out the Nodes separately (`src/diagram/check.ts`). The tests and samples use the whole `parse`.

### The command

| Option | Does |
|---|---|
| `-o, --output <file>` | The diagram to create or update; without it the Source goes to standard output |
| `--root <folder>` | Import only this root; repeatable |
| `--var-file <file>`, `--var <name=value>` | Terraform variables; repeatable |
| `--all-links` | Draw permission, security group and private DNS Links too |
| `--all` | Draw the plumbing too, and all Links |
| `--dry-run` | Say what would change and write nothing |
| `--force` | Replace a diagram that has no import record |

A diagram with no record is refused without `--force`. Broken Terraform syntax stops the run, names the file and writes nothing. Everything else that can't be read is a warning in the summary, which goes to standard error.

## Structure

- `src/infrastructure.ts`: what every import type produces: Nodes with stable keys, Links, and notes. It knows nothing of Terraform or of Mariner's text.
- `src/diagram/`: turns that into Source, and updates an existing one. It knows nothing of Terraform.
- `src/terraform/`: reads Terraform. `azure/` holds the Azure tables and rules; AWS will sit beside it.

## Testing

Through the public library: a Terraform folder in, Mariner text out.

- Small fixtures in the repository, written for this project: one network, a web app, several roots, repeats, and updating after hand edits. Every result goes through Mariner's own `parse`.
- `pnpm samples` downloads real MIT-licensed projects at pinned commits, imports each and checks it parses, that a second run changes nothing, and that nesting and Links are not empty. Each runs in its own process, up to four at once. They are not copied into this repository.

| Sample | Tests |
|---|---|
| `Azure/terraform` quickstarts, including `301-hub-spoke` | Ordinary single-root code |
| `Azure/appservice-landing-zone-accelerator` | One root, hub and spoke, nested modules |
| `Azure/AKS-Landing-Zone-Accelerator` | Roots that look each other up (picked with `--root`, as another folder there uses them as modules); Azure Verified Modules |
| `microsoft/AzureTRE` | Size: 272 files over many roots |

This can't prove that a diagram matches what is deployed, or that every repository will look tidy.
