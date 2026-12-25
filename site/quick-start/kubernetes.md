# Kubernetes quick start

Turn manifests, a Helm chart or a Kustomize overlay into a diagram. It assumes you have [installed](/quick-start/install) the command.

## Import a folder

The command is the same for all three. It works out what is in the folder:

<<< @/examples/out/kubernetes.sh

It never talks to a cluster. A chart needs `helm` to be installed, and an overlay needs `kubectl`. To try it without your own code, save these in a folder called `shop`:

::: details web.yaml
<<< @/examples/kubernetes/shop/web.yaml
:::

::: details api.yaml
<<< @/examples/kubernetes/shop/api.yaml
:::

::: details data.yaml
<<< @/examples/kubernetes/shop/data.yaml
:::

It says what it drew and what it left out:

<<< @/examples/out/kubernetes.txt{txt}

## What you get

Two files. `shop.mariner` is the diagram, as text:

<<< @/examples/out/kubernetes.mariner{mariner}

`shop.mariner.import.json` is its [import record](/learn/keeping-up-to-date#import-record). Keep the two together, and commit both.

## Look at it

Open the [Mariner playground](https://ioroot.github.io/mariner-docs/playground/), start a new diagram, and paste in the text of `shop.mariner`.

<Diagram name="kubernetes" label="Users reach an ingress, which sends to a web server and an API, which use a database and a cache" />

## Update it

Run the same command after the code changes. Your own edits to `shop.mariner` [are kept](/learn/keeping-up-to-date#your-changes).

## Next

- [Kubernetes manifests](/importers/kubernetes)
- [Helm charts](/importers/helm), and how to give them values
- [Kustomize overlays](/importers/kustomize)
