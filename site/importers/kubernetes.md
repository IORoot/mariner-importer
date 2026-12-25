# Kubernetes manifests

Draws the workloads in a folder of manifests, in their namespaces, with the ways in from outside and what each one uses.

<<< @/examples/out/kubernetes.sh

<Diagram name="kubernetes" label="Users reach an ingress called shop.example.com, which sends to web and api. The API uses a database and a cache" />

:::: details The manifests for this diagram
::: code-group
<<< @/examples/kubernetes/shop/web.yaml
<<< @/examples/kubernetes/shop/api.yaml
<<< @/examples/kubernetes/shop/data.yaml
:::
::::

::: details The diagram as text
<<< @/examples/out/kubernetes.mariner{mariner}
:::

It says what it drew and what it left out:

<<< @/examples/out/kubernetes.txt{txt}

No cluster is contacted, whatever your `kubectl` is set up to use. Plain manifests don't need `kubectl` or `helm` to be installed.

This page covers what is the same for manifests, charts and overlays. [Helm charts](/importers/helm) and [Kustomize overlays](/importers/kustomize) have pages for what is special to them.

## The folder to give it

Give it a folder, and it looks through everything inside:

```sh
mariner-import kubernetes ./deploy -o cluster.mariner
```

| It finds | And treats it as |
|---|---|
| a folder with a `Chart.yaml` | one [chart](/importers/helm) |
| a folder with a `kustomization.yaml` | one [overlay](/importers/kustomize), unless another one uses it |
| other `.yaml`, `.yml` and `.json` files with a `kind` and an `apiVersion` | one set of manifests, all together |

Other files are ignored, and so are folders called `node_modules` or starting with a dot. If it finds more than one of these, they are drawn [side by side](/learn/what-an-import-is#root).

You can also give it one file:

```sh
mariner-import kubernetes ./deploy/web.yaml -o web.mariner
```

## Options

[`--values`](/importers/helm#values) and [`--set`](/importers/helm#set) are for Helm charts. [The options for every import type](/reference/command#every-import-type) work here too.

### `--namespace` {#namespace}

Says which namespace to use for whatever doesn't name one. Without it, that is `default`.

```sh
mariner-import kubernetes ./deploy --namespace shop -o cluster.mariner
```

It is like `kubectl apply --namespace`. A manifest that names its own namespace keeps it. For a chart, it is the namespace of the release.

It matters for more than looks. A Service is found by its name and namespace together, so the wrong namespace can lose links.

### `--all-links` with Kubernetes {#all-links}

Draws the telemetry links, from settings such as `OTEL_EXPORTER_OTLP_ENDPOINT`. They are the same settings as [for Compose](/importers/docker-compose#all-links).

### `--all` with Kubernetes {#all}

Draws the resources that are normally left out, as rectangles, and every link.

<<< @/examples/out/kubernetes-all.sh

<Diagram name="kubernetes-all" label="The same diagram, with a ConfigMap, a Secret and an autoscaler joined to the API" />

Each ConfigMap and Secret is joined to the workloads that use it. That is a good way to see who shares what. The contents of a Secret are never read.

## What is drawn {#drawn}

| In Kubernetes | In the diagram |
|---|---|
| a namespace with something in it | a zone on the cluster |
| Deployment, StatefulSet, DaemonSet, CronJob, ReplicaSet, ReplicationController, Pod | an object, once each |
| `replicas` | a number after the name: `web ×2` |
| a HorizontalPodAutoscaler for a workload | `×N` after the workload's name |
| a claim for a volume | a volume, joined to the workload |
| an ingress, a route or a gateway | a load balancer, named after its host |
| a Service of type `LoadBalancer` | a link from `Users` to the workload |
| any other Service | not a node: it becomes the label of a link, such as `web :80` |
| Job, ConfigMap, Secret, ServiceAccount, Role, NetworkPolicy and the rest | nothing, but counted in the summary |

The image decides the type and icon of a workload: see [Container images](/reference/container-images). If a pod has several containers, the one with the workload's name is used, or else the first.

### Ways in {#ways-in}

These are read as ways in from outside, each with a link from `Users`:

- `Ingress`
- Gateway API: `Gateway`, with `HTTPRoute`, `GRPCRoute`, `TCPRoute`, `TLSRoute` and `UDPRoute`
- Traefik: `IngressRoute`, `IngressRouteTCP` and `IngressRouteUDP`
- Istio: `Gateway` and `VirtualService`
- a Service of type `LoadBalancer`

A Service of type `NodePort` isn't one of them. Routes that only join workloads to each other, as in a service mesh, aren't ways in either.

### What is joined

A link is drawn between two workloads when a setting in one names a Service that sends to the other. The settings read are:

- `env`, with `$(NAME)` filled in
- the ConfigMaps that `env` and `envFrom` use
- `command` and `args`
- the files in a mounted ConfigMap

A Service can be named in any way that works in a cluster: `db`, `db.data`, or `db.data.svc.cluster.local`.

## What it can and can't do {#limits}

| It can | It can't |
|---|---|
| draw manifests, charts and overlays together | read a live cluster |
| read addresses in settings and ConfigMaps | read one from a Secret, on purpose, so a `DATABASE_URL` kept there gives no link |
| follow the routes listed above | follow the routes of other controllers |
| count custom resources, or draw them with `--all` | know what an operator makes from one |
| draw an Argo CD or Flux resource with `--all` | fetch and draw what it deploys: import that folder too |
| draw `NetworkPolicy` with `--all` | show what one allows or blocks |

If a database's address is in a Secret, add the link to the diagram by hand. It [stays](/learn/keeping-up-to-date#your-changes).
