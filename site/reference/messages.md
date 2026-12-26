# Messages

What each message means, and what to do. Words in *italics* stand for your own names. A message that stops an import means that nothing was written.

## About the command

**"*helm*" can't be imported. "terraform", "compose", "kubernetes" and "azure" can.**\
The first word has to be one of the four. Charts and overlays are imported with `kubernetes`.

**--*values* is only for *kubernetes*.**\
The option belongs to [another import type](/reference/command#all-options).

**Unknown option '--*name*'.**\
See [all options](/reference/command#all-options).

**--var takes name=value, not "*text*".**\
Write `--var environment=production`, with no spaces around the equals sign.

**Use --file or --root, not both.**\
[`--file`](/importers/docker-compose#file) describes one project, and [`--root`](/reference/command#root) chooses between several.

***path* is a file. Give its folder to use --file or --root.**\
You gave one Compose file to import. Those options are for a folder.

**--values and --set are for Helm charts, and there is none here.**\
The folder has manifests or overlays, but no `Chart.yaml`. Check the folder.

## About Azure commands {#azure}

**"*type*" isn't a type. Give Azure's name, such as microsoft.compute/virtualmachines, or one of: *names*.**\
The value given to [`--types`](/reference/command#types) is neither a short name nor an Azure type.

**"*value*" isn't a subscription id. It looks like 00000000-0000-0000-0000-000000000000: names can't be looked up.**\
[`--subscription`](/reference/command#subscription) takes the id, which `az account list` shows.

**--group-by takes network or resource-group, not "*value*".**\
See [`--group-by`](/reference/command#group-by).

**"*name*" can't be the name of a resource group.**\
Azure allows letters, numbers, `_`, `-`, `.` and brackets, and no `.` at the end.

***folder* already holds *files*. Give another folder, or --force to replace them.**\
There are results there from an earlier run, or a `commands.sh` that the importer didn't write.

**azure needs a folder of results, or --commands \<folder\>.**\
Give one of the two: see [Azure](/importers/azure#draw).

**Give azure a folder of results or --commands, not both.**\
Writing the commands and drawing their results are two runs, with the commands run between them.

**--*option* doesn't apply to --commands.**\
`--output`, `--root`, `--all`, `--all-links`, `--partial` and `--group-by` are about diagrams, and none is drawn.

## About Azure results

**There is no folder at *path*.**\
The path is wrong, or is a file.

**There are no results in *folder*. Run sh *folder*/commands.sh where az is logged in, then import the folder.**\
None of the result files is there, or none holds results.

**There is more to fetch after *files*, so nothing was drawn. *script* now has only the commands for the rest. Run sh *script* where az is logged in, then import the folder again. Or draw what there is with --partial.**\
Azure gives at most 1,000 things at a time. See [Results that come in pages](/importers/azure#pages).

**There is more to fetch after *files*, so nothing was drawn. Without --dry-run, *script* is rewritten with the commands for the rest.**\
[`--dry-run`](/reference/command#dry-run) writes nothing, so the commands weren't rewritten.

**There is more to fetch after *files*, so nothing was drawn. *script* is one the importer didn't write, so it was left. Move it away.**\
Move that `commands.sh` elsewhere and import again.

***file* says there is more, but its skip token isn't one Azure would give. Write the commands again with --commands and --force, or draw what there is with --partial.**\
The token goes into a script that you run, so anything unusual is refused. The file has been damaged or changed.

**There is more to fetch, but plan.json doesn't say what was asked for. Write the commands again with --commands, or draw what there is with --partial.**\
The rest is asked for with the same question as the first page, which `plan.json` records.

**plan.json doesn't fit *file*. Write the commands again with --commands and --force.**\
`plan.json` has been changed, or isn't the one these results came from.

**Nothing in the results is of the type "*type*". There are: *types*.**\
The value given to [`--types`](/reference/command#types) is a type, but the folder has none of it. The message lists what there is. If it should be there, check that its [command](/reference/command#commands) was run.

**Nothing in the results is in the resource group "*name*". There are: *groups*.**\
The same, for [`--resource-group`](/reference/command#resource-group).

**Nothing in the results is in the subscription "*id*". There are: *subscriptions*.**\
The same, for [`--subscription`](/reference/command#subscription), which takes the id and not the name.

**Nothing in the results matches all of those together. The types are: *types*. The resource groups are: *groups*.**\
Each thing asked for is there, but none of them is all of it at once. See [Draw part of it](/importers/azure#part).

**The list was left, so nothing was drawn.**\
Ctrl-C or Ctrl-D at the [list of types and resource groups](/importers/azure#part).

**--root doesn't apply to azure.**\
The folder of results is read as a whole.

### Warnings {#azure-warnings}

***virtual-machines.json* is missing, so it wasn't read. Run its command again.**\
Also said of a file that is empty, isn't JSON, can't be opened or doesn't hold results. See [Results that are missing](/importers/azure#missing).

***virtual-machines.json* has more, but no skip token to fetch it with. What it holds is drawn, and nothing is removed because of it. Run its command again.**\
Said with [`--partial`](/reference/command#partial), of a file whose skip token isn't one Azure would give.

***virtual-machines.json* doesn't hold every result. What it holds is drawn, and nothing is removed because of it. Run its command again.**\
Azure cut the result short without saying how to get the rest.

**network-security-groups.json holds no rules, as its command didn't ask for them then. Write the commands again with --commands and --force, and run those for network-security-groups.json and public-ip-addresses.json.**\
The commands were written before [rules](/importers/azure#rules) were asked for. The groups are drawn without them.

**The results hold no rules for your web application firewall policies, as they weren't asked for then. Write the commands again with --commands and --force, and run the one for waf-policies.json.**\
The commands were written before [their rules](/importers/azure#waf) were asked for. The policies are drawn without them.

**plan.json doesn't say what was asked for, so an update removes nothing.**\
The file that [`--commands`](/reference/command#commands) wrote beside the script is missing or damaged. Put it back, or write the commands again.

***12* kept as they were, as they weren't read.**\
Part of the summary of an update. See [Import again](/importers/azure#again).

## About the diagram

***file* wasn't made by an import, or has lost *file*.import.json. Use --force to replace it.**\
The [import record](/learn/keeping-up-to-date#import-record) isn't beside the diagram. Get it back from version control, or write to another file. [`--force`](/reference/command#force) loses your changes.

***file* can't be read as an import record. Restore it, or use --force to start the diagram again.**\
The import record is damaged, perhaps by a merge. Get both files back from the same commit.

***file* was written by a newer version of mariner-importer.**\
[Update the importer](/quick-start/install#update-it).

**The diagram was made from *terraform*, so *compose* would replace all of it. Use another file.**\
Each diagram has [one import](/learn/keeping-up-to-date#one-import).

**The diagram already has a mistake in it, so it wasn't updated. *line*: *what is wrong***\
Someone's edit isn't valid Mariner. The message gives the line. See [Errors](https://ioroot.github.io/mariner-docs/syntax/errors) in the Mariner docs. A common one is an id that was changed in a node but not in its links.

**Mariner couldn't read the diagram this made, which is a fault in mariner-importer.**\
Please [report it](https://github.com/IORoot/mariner-importer/issues), with the message.

## About Terraform

**There is no folder at *path*.**\
The path is wrong, or is a file. Terraform is imported by the folder. A path given to `--root` is from the folder being imported.

**There are no .tf files in *path*.**\
Folders called `examples`, `tests` or `fixtures` are skipped. Name one with [`--root`](/reference/command#root) to import it anyway.

***path* has no resources or modules, so there is nothing to draw.**\
The folder has no Terraform that makes anything, so an update would have emptied the diagram. Check the path, or the one given to [`--root`](/reference/command#root).

**There is no variables file at *path*.**\
The path given to [`--var-file`](/importers/terraform#var-file) is from the folder you are in.

***file* isn't valid Terraform, so nothing was imported.**\
The lines after it say where. `terraform validate` or `terraform fmt` will find the same fault.

### Warnings {#terraform-warnings}

**The module *source* isn't on disk, so what it makes isn't known. \`terraform init\` would fetch it.**\
See [Modules](/importers/terraform#modules). The import carries on without it.

***AWS* isn't supported yet, so *12* of its resources are not drawn.**\
Only Azure is drawn for now.

**Couldn't read an expression, so it counts as unknown.**\
The importer doesn't understand part of the code. A name may be less exact, or a link may be missing.

## About Docker Compose

**There is no Compose file in *path*. Use --file if it has another name.**\
None of the [standard names](/importers/docker-compose#the-folder-to-give-it) is in the folder or in any below it.

**There is no Compose file in *path*.**\
The folder given to `--root` has none.

***file* isn't there.**\
A file named by `--file`, `include` or `extends` is missing.

***file* includes itself.** and ***file*: the service *name* extends itself.**\
Two files or services each depend on the other. Compose refuses them too.

***file*: the service *name* extends one that isn't there.**\
Check the names under `extends`.

### Warnings {#compose-warnings}

**Behind a profile, so not drawn (--profile adds them): *adminer*.**\
See [`--profile`](/importers/docker-compose#profile).

## About Kubernetes, Helm and Kustomize

**There are no Kubernetes manifests, charts or kustomizations in *path*.**\
A manifest has a `kind` and an `apiVersion`. Templates outside a chart aren't manifests.

***path* has no chart, kustomization or manifests of its own.**\
The folder given to `--root` has only folders of charts or overlays in it. Name one of those.

***The chart shop* needs *helm*, which isn't installed or isn't on the PATH.**\
Install [Helm](https://helm.sh/docs/intro/install/), or [kubectl](https://kubernetes.io/docs/tasks/tools/) for an overlay.

**The chart *name* needs others that aren't downloaded. Fetch them with: helm dependency update "*path*"**\
Run that command, then import again. It goes online.

***helm* couldn't write out *the chart shop*.**\
What follows is Helm's or kubectl's own message. Often a value is required that the chart has no default for. Give it with [`--values`](/importers/helm#values) or [`--set`](/importers/helm#set).

***file* uses *address*, which would have to be downloaded. Put a copy beside it and name that.**\
An overlay uses a [remote resource](/importers/kustomize#limits).

***file* uses *path*, which isn't there.**\
A kustomization names a file or folder that is missing.

## About YAML

***file*:*line* isn't valid YAML (*reason*).**\
The file has a mistake at that line. If the file isn't meant to be read, import a narrower folder.

***file* can't be read: it has an anchor that is missing or used too many times.**\
A `*name` has no `&name` before it, or the file repeats itself without end.

***path* isn't there.**\
Check the path of the folder.
