# Keeping a diagram up to date

You have imported a diagram, fixed its labels and moved things to where they make sense. Now the code changes. You want the change, and you want to keep your afternoon's work.

## Update {#update}

Run the same command again. If the output file exists, the import updates it instead of writing a new one:

<<< @/examples/out/tutorial-2.sh

<<< @/examples/out/tutorial-2.txt{txt}

One rule decides everything: **the code decides what exists, and you decide how it looks.** Only the lines that have to change are changed. If nothing in the code has changed, the text of the diagram stays exactly as it was.

An update from live Azure is more careful, as it may not have read everything: see [Import again](/importers/azure#again).

## Import record {#import-record}

A label in the diagram says `Orders API`, and the code says `api`. Did you change the label, or did the code change? The diagram alone can't say.

So each import also writes an **import record**: a file beside the diagram, with `.import.json` added to its name. It holds what the importer last wrote for each node and link. What differs from the record is yours.

- **Commit both files**, and move or rename them together.
- **Don't edit it**, except to [bring back something you deleted](#deleting).
- **If it is lost**, the importer refuses to touch the diagram. It can't tell your work from its own. Get the file back from version control, or use [`--force`](/reference/command#force) to start again.

## What you can change {#your-changes}

| You | Then an update |
|---|---|
| change a label | leaves it, even if the name changes in the code |
| change the type of a node | leaves it |
| add colours, icons or other attributes | leaves them |
| move something, by position or to another platform | leaves it there |
| add your own nodes, links and comments | leaves them |
| change the header, such as the renderer or the camera | leaves it |
| change the id of a node, in its line and its links | follows the new id |
| change the operator or label of a link | leaves it |
| delete a node or a link | leaves it out |

If you change a node's id, leave its label alone until the next import. The importer recognises it by its type and label. If you change both at once, it takes the node for one you deleted.

If the importer's platform goes from the code but you had put something of your own on it, yours moves out to the platform around it.

## Deleting {#deleting}

Delete a node with everything that mentions it, and it stays deleted. The summary lists what is being left out, so that it isn't forgotten:

<<< @/examples/out/tutorial-3.txt{txt}

To bring something back, open the import record, find its entries, and remove the ones with `"deleted": true`. A node has one, and so does each of its links. The next import adds them as new.

## When the code renames something {#renames}

The importer knows a thing by its name in the code: a Terraform address, a Compose service, a Kubernetes kind, namespace and name, or an Azure resource id. If you rename it there, the old one is removed and a new one is added. Changes you made to the old one go with it.

Terraform can say that something has only moved, with a `moved` block. The importer reads those and carries your changes over.

A folder has a name too. If you import a parent folder and rename a [root](/learn/what-an-import-is#root) inside it, everything in that root counts as renamed.

## One diagram, one import {#one-import}

An update replaces what the last import wrote. So give each diagram one command and keep to it:

- Importing with a different `--root` or `--profile` removes what the new command doesn't include.
- Importing without `--all` after an import with it removes the plumbing again.
- Importing another [import type](/learn/what-an-import-is#import) into the same file is refused.

Write the command down where the next person will find it, such as in a script or [in CI](/guides/update-in-ci).
