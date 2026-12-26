# Import record

The file that an import writes beside a diagram, as `<diagram>.import.json`. Why there is one is in [Learn](/learn/keeping-up-to-date#import-record).

::: details The record of the first import in the tutorial
<<< @/examples/out/tutorial-1.json
:::

| Name | Holds |
|---|---|
| `version` | the version of the format, which is 1 |
| `about` | a note for whoever opens the file |
| `importType` | `terraform`, `compose`, `kubernetes` or `azure` |
| `groupBy` | `resource-group`, if an `azure` diagram is [grouped](/importers/azure#group-by) that way |
| `nodes` | every node the code has, by its key |
| `links` | every link the code has, by the keys of its two ends |

## Keys

A key is what something is called in the code. It is how the next import finds the same thing again.

| Import type | A key looks like |
|---|---|
| `terraform` | `module.worker.azurerm_linux_virtual_machine.this` |
| `compose` | `service.web`, `network.front`, `volume.orders` |
| `kubernetes` | `Deployment/shop/web` |
| `azure` | the resource id in lower case: `/subscriptions/…/resourcegroups/shop/providers/…` |

If the thing is in a [root](/learn/what-an-import-is#root) below the imported folder, the root's path comes first: `blog//service.db`. If one block is drawn on several platforms, the platform's key comes last, after ` @ `.

## What is written for each

| Name | On | Holds |
|---|---|---|
| `id` | nodes, links | its id in the diagram |
| `type` | nodes | the type the importer gives it |
| `label` | nodes, links | the label the importer gives it |
| `icon` | nodes | the name of its icon at simpleicons.org |
| `parent` | nodes | the key of the platform it stands on |
| `at` | nodes | where the importer put it in a new `azure` diagram, as `x,y` |
| `operator` | links | `-->`, `<-->` or `---` |
| `deleted` | nodes, links | `true` if you took it out of the diagram |

Remove an entry with `deleted` to [bring the thing back](/learn/keeping-up-to-date#deleting). Don't change anything else.

A record holds no settings and no secrets, so it is as safe to commit as the diagram. In TypeScript it is an [`ImportRecord`](/reference/library#ImportRecord).
