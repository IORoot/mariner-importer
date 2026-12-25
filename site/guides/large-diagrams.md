# Make a large diagram readable

Turn an import with too much in it into something people can follow. Past about 100 links a diagram is hard to read. It is also slow for Mariner to open, taking up to minutes.

It assumes you know what a [root](/learn/what-an-import-is#root) is.

## 1. Draw less

Start with the folder. A diagram of one system says more than a diagram of everything.

```sh
mariner-import terraform infra --root networking --root shop -o shop.mariner
```

Make several diagrams, one for each question that people ask. An import is cheap, and each diagram is kept up to date by its own command.

## 2. Leave out the extra links

If you used [`--all`](/reference/command#all) or [`--all-links`](/reference/command#all-links), import again without it. The extra nodes and links are taken out, and your changes to the rest are kept.

## 3. Delete what doesn't help

Delete nodes that everything uses, such as a log store or a container registry. Delete their links too. They [stay deleted](/learn/keeping-up-to-date#deleting).

## 4. Close what is background

A platform can be shown as one closed block. Add `collapsed` to its line:

```mariner
azure-vnet vnet-hub "Hub network" [collapsed] {
```

A reader can still open it. See [Platforms](https://ioroot.github.io/mariner-docs/syntax/platforms#collapsed) in the Mariner docs.

## 5. Arrange the rest

Mariner places things by itself, and does it again when something is added. To keep something where it is, give it a [position](https://ioroot.github.io/mariner-docs/syntax/placement), by dragging it in the [playground](https://ioroot.github.io/mariner-docs/playground/) or by adding `at:` to its line. An update leaves positions alone.
