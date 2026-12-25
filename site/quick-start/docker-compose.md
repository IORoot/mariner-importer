# Docker Compose quick start

Turn a Compose project into a diagram. It assumes you have [installed](/quick-start/install) the command.

## Import a folder

Go to the folder with your `compose.yaml` or `docker-compose.yml`, and import it:

<<< @/examples/out/tutorial-1.sh

Docker does not need to be installed or running. To try it without your own project, save this as `compose.yaml` in an empty folder:

::: details compose.yaml
<<< @/examples/tutorial/compose.yaml
:::

It says what it drew:

<<< @/examples/out/tutorial-1.txt{txt}

## What you get

Two files. `shop.mariner` is the diagram, as text:

<<< @/examples/out/tutorial-1.mariner{mariner}

`shop.mariner.import.json` is its [import record](/learn/keeping-up-to-date#import-record). Keep the two together, and commit both.

## Look at it

Open the [Mariner playground](https://ioroot.github.io/mariner-docs/playground/), start a new diagram, and paste in the text of `shop.mariner`.

<Diagram name="tutorial-1" label="Users reach a web proxy, which calls an API, which uses a database with a volume" />

## Update it

Run the same command after the project changes. Your own edits to `shop.mariner` [are kept](/learn/keeping-up-to-date#your-changes).

## Next

[Docker Compose](/importers/docker-compose) covers every option, what is read, and what can't be.
