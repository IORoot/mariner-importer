# Why import

A diagram of your infrastructure is right on the day it is drawn. Then someone adds a cache.

## The problem

Someone draws the system by hand. It takes an afternoon, and it is good. A month later a database has moved to another subnet, and the diagram says otherwise. Nobody is told. After a few more changes nobody trusts it, and the next person who needs a diagram starts again.

The facts are not missing. They are in your Terraform, Compose files or manifests, and those are always right, because they are what gets deployed. They are just hard to see. The link between an API and its database may be one environment variable, in one file out of forty.

The opposite tool has its own problem. A diagram generated from code is current, but it shows everything, says it in the code's words, and is thrown away and made again each time. You can't fix a label, move a box or add the payment provider, because the next run undoes it.

## What the importer does

The importer reads the code and writes a [Mariner](https://ioroot.github.io/mariner-docs/) diagram. Then it keeps the two in step:

- **The code decides what exists.** Run the import again, and what is new is added and what has gone is removed.
- **You decide how it reads.** Your labels, colours, positions and additions stay, and what you delete stays deleted.
- **It leaves out what buries the picture.** Network interfaces and role assignments are used to work out what stands where, and aren't drawn from code.
- **It needs nothing but the files.** There is no login, no plan, no cluster and no network. For [Azure](/importers/azure), you make the files, by running its commands.

A diagram is a text file, so it is reviewed, compared and committed like the code it came from.

## What it doesn't do

An import of code draws what the code says, not what is running. If someone changed a setting by hand in a portal, the diagram doesn't know. For what is running in Azure, there is the [Azure importer](/importers/azure). For live values on a diagram, see [Live data](https://ioroot.github.io/mariner-docs/live-data/) in the Mariner docs.

## Where next

[What an import is](/learn/what-an-import-is) has the few ideas that the rest of these docs use.
