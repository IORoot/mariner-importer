# TypeScript quick start

Import from your own program, without the command. It assumes the importer is in `~/mariner-importer`, as [Install](/quick-start/install) puts it.

## Add it to your project

```sh
pnpm add link:$HOME/mariner-importer
```

It has to be a link. The importer is TypeScript that Node runs as it is, and Node refuses to do that for a package copied into `node_modules`.

## Import a folder

<<< @/examples/library/import.ts

[`importCompose`](/reference/library#importCompose) reads the folder. [`importTerraform`](/reference/library#importTerraform) and [`importKubernetes`](/reference/library#importKubernetes) are used in the same way. [`writeRecord`](/reference/library#writeRecord) turns the [import record](/learn/keeping-up-to-date#import-record) into text to save.

Run it with Node 22.18 or later:

```sh
node import.ts
```

## Update a diagram

Give it the diagram as it is now, and it changes only what the code changed:

<<< @/examples/library/update.ts

[`readRecord`](/reference/library#readRecord) reads the record back. An [`ImportError`](/reference/library#ImportError) is something to put right in the folder or the options, and its message says what.

## Next

[Library](/reference/library) has every function and type, and how to draw something that no import type reads.
