# Helm charts

Draws what a chart would install, with the values you choose.

<<< @/examples/out/helm-values.sh

<Diagram name="helm-values" label="Users reach an ingress, which sends to four copies of web, which uses a database and a cache" />

:::: details The chart for this diagram
::: code-group
<<< @/examples/helm/shop/values.yaml [values.yaml]
<<< @/examples/helm/production.yaml [production.yaml]
<<< @/examples/helm/shop/templates/web.yaml{yaml} [templates/web.yaml]
<<< @/examples/helm/shop/templates/data.yaml{yaml} [templates/data.yaml]
<<< @/examples/helm/shop/templates/migrate.yaml{yaml} [templates/migrate.yaml]
:::
::::

::: details The diagram as text
<<< @/examples/out/helm-values.mariner{mariner}
:::

A chart is turned into manifests with `helm template`, and those are drawn as on [Kubernetes manifests](/importers/kubernetes#drawn). So [Helm](https://helm.sh/docs/intro/install/) has to be installed. Nothing is installed in a cluster, and no cluster is contacted.

## The folder to give it

Give it the chart's folder, the one with `Chart.yaml` in it:

<<< @/examples/out/helm.sh

Or give it a parent folder. Every chart inside is drawn [side by side](/learn/what-an-import-is#root), with one exception: a chart inside another chart is drawn as part of it. Library charts are skipped, as they install nothing by themselves.

It has to be a folder on your machine. A chart from a repository has to be downloaded first:

```sh
helm pull example/shop --untar
mariner-import kubernetes ./shop -o shop.mariner
```

## Charts that use other charts

If `Chart.yaml` lists dependencies, they have to be in the chart's `charts` folder. The importer doesn't download them. It says so, and gives you the command:

```txt
The chart shop needs others that aren't downloaded. Fetch them with: helm dependency update "deploy/shop"
```

## Options

[The options for every import type](/reference/command#every-import-type) work here too, and so does everything on [Kubernetes manifests](/importers/kubernetes#options).

### `--values` {#values}

Reads values from a file, over the chart's own `values.yaml`. It can be given more than once, and a later file wins over an earlier one.

This is the option that matters most. A chart's own values are often the smallest thing that works. In the chart above they turn off the ingress and the cache, so without `--values` neither is drawn.

The path is from the folder you are in, not from the chart.

### `--set` {#set}

Sets one value, as `name=value`. It wins over every file, and can be given more than once.

<<< @/examples/out/helm-set.sh

It is passed to `helm` as it is, so [Helm's own rules](https://helm.sh/docs/intro/using_helm/#the-format-and-limitations-of---set) for lists and commas apply.

::: warning
With several charts in one import, `--values` and `--set` apply to all of them. If they need different values, import each chart by itself, with [`--root`](/reference/command#root), into its own diagram.
:::

### `--namespace` with a chart {#namespace}

Sets the namespace of the release, as `helm install --namespace` does.

<<< @/examples/out/helm-namespace.sh

Without it, the release is in `default`.

## What is special about a chart

- **The release has the name of the chart.** Most charts put it in the names of what they make. It can't be changed.
- **Hooks aren't drawn**, even with `--all`. Something with a `helm.sh/hook` annotation, such as a migration or a test, runs once around an install. The summary counts them.

## What it can and can't do {#limits}

| It can | It can't |
|---|---|
| draw a chart in a folder | read a `.tgz` file, a repository or an `oci://` address |
| use your values files and `--set` | read the values of an installed release: save them first with `helm get values` |
| draw charts that are inside a chart | download them |
| draw what a chart makes in an empty cluster | see what `lookup` would find in yours |
| draw several charts at once | give each its own values |
| | read a `helmfile.yaml` |

[The limits for manifests](/importers/kubernetes#limits) apply as well.
