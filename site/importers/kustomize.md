# Kustomize overlays

Draws what each overlay would apply, with the overlays side by side.

<<< @/examples/out/kustomize.sh

<Diagram name="kustomize" label="Two zones: overlays/dev with web and a database, and overlays/production with an ingress and four copies of web" />

:::: details The files for this diagram
::: code-group
<<< @/examples/kustomize/base/kustomization.yaml [base/kustomization.yaml]
<<< @/examples/kustomize/base/shop.yaml [base/shop.yaml]
<<< @/examples/kustomize/overlays/dev/kustomization.yaml [overlays/dev/kustomization.yaml]
<<< @/examples/kustomize/overlays/production/kustomization.yaml [overlays/production/kustomization.yaml]
<<< @/examples/kustomize/overlays/production/ingress.yaml [overlays/production/ingress.yaml]
:::
::::

::: details The diagram as text
<<< @/examples/out/kustomize.mariner{mariner}
:::

An overlay is turned into manifests with `kubectl kustomize`, and those are drawn as on [Kubernetes manifests](/importers/kubernetes#drawn). So [kubectl](https://kubernetes.io/docs/tasks/tools/) has to be installed. No cluster is contacted.

## The folder to give it

Give it the folder that holds the base and the overlays. Each overlay is drawn. The base isn't, because the overlays use it, and it would only repeat them.

To draw one environment, name its overlay with [`--root`](/reference/command#root):

<<< @/examples/out/kustomize-root.sh

::: tip
Give the parent folder and `--root`, rather than the overlay's own folder. You can then add other overlays to the same diagram later without losing your changes.
:::

A folder with a `kustomization.yaml` that nothing else uses is drawn too, even if you think of it as a base. A folder of loose manifests that no kustomization uses is drawn as [manifests](/importers/kubernetes). If the folder you import has a kustomization of its own, those stand in a zone called *Other manifests*.

## Options

Kustomize has no options of its own, because an overlay is where its settings go. [`--namespace`](/importers/kubernetes#namespace), [`--all`](/importers/kubernetes#all) and [`--all-links`](/importers/kubernetes#all-links) work as for manifests. An overlay with a `namespace` of its own keeps it, whatever `--namespace` says.

[`--values`](/importers/helm#values) and [`--set`](/importers/helm#set) are for charts. They are refused if the folder has none.

## What it can and can't do {#limits}

| It can | It can't |
|---|---|
| draw overlays, bases and components on your machine | use a remote one, such as `github.com/example/app?ref=v1` |
| apply patches, images, replicas and generators, as `kubectl` does | run plugins, or turn on Helm charts inside a kustomization |
| draw every overlay in one diagram | draw what is different between two |

For a remote resource, the message names it. Put a copy in the folder and use that:

```txt
base/kustomization.yaml uses github.com/example/app?ref=v1, which would have to be downloaded. Put a copy beside it and name that.
```

[The limits for manifests](/importers/kubernetes#limits) apply as well.
