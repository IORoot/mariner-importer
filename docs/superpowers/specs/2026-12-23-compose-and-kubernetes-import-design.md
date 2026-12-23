# Docker Compose and Kubernetes import

Status: built 2026-12-23

Adds two import types to the design in `2026-12-23-mariner-importer-design.md`, which still holds for everything not said here. Terms are those of Mariner's `GLOSSARY.md`.

## Problem Statement

Mariner diagrams can be made from Azure Terraform, but much of what people run is described in Docker Compose files, Kubernetes manifests, Helm charts or Kustomize overlays. Drawing those still means writing the Source by hand, and again whenever they change.

## Solution

```sh
mariner-import compose ./app -o app.mariner
mariner-import kubernetes ./deploy -o cluster.mariner
```

Each reads a folder and writes a diagram, or updates one, keeping the author's changes as the Terraform import does. The second works out for itself whether it was given plain manifests, a Helm chart or Kustomize.

## User Stories

### Docker Compose

1. As a developer, I want to point the importer at a folder with a Compose file, so that I get a diagram of the stack without writing Source.
2. As a developer, I want each service on its network, inside its Docker host, so that I can see what can reach what.
3. As a developer, I want a service on several networks to stand on the first and be joined to the others, so that bridging services stand out.
4. As a developer, I want the default network drawn when a file names none, so that every diagram has the same form.
5. As a developer, I want an arrow from a service to each one it depends on, links to, or names in its environment, so that I can follow a request.
6. As a developer, I want databases, caches, queues and proxies to look like what they are, with their product's Icon, so that I can read the diagram at a glance.
7. As a developer, I want named volumes drawn and joined to what uses them, so that I can see where data is kept.
8. As a developer, I want folders mounted from my machine left out, so that development settings don't clutter the diagram.
9. As a developer, I want the override file and `.env` used as Docker uses them, so that the diagram shows what `docker compose up` would start.
10. As a developer, I want `extends`, `include`, anchors and merge keys followed, so that a file split up for tidiness still imports.
11. As a developer, I want to choose files with `--file`, so that I can draw the development or production variant.
12. As a developer, I want services behind a profile left out and listed, and added with `--profile`, so that nothing is missing without my knowing.
13. As a developer with several stacks in one repository, I want them side by side, so that I see everything in one diagram.
14. As someone whose stacks share an external network, I want a service that names one in another stack joined to it, so that a shared proxy or database makes sense.

### Kubernetes

15. As a platform engineer, I want each Deployment, StatefulSet, DaemonSet and CronJob drawn once with its replica count, so that the diagram shows workloads rather than Pods.
16. As a platform engineer, I want workloads inside their namespace, inside the cluster, so that the boundaries are plain.
17. As a platform engineer, I want lines from an Ingress to the workloads behind its Services, labelled with the Service and port, so that I can trace traffic without a shape for every Service.
18. As a platform engineer, I want Gateway API, Traefik and Istio routes understood, so that clusters that don't use Ingress still show how traffic gets in.
19. As a platform engineer, I want workloads joined when one names another's Service in its environment, arguments or ConfigMaps, so that I can see what calls what.
20. As a platform engineer, I want volume claims drawn and joined to what uses them, so that I can see which workloads hold data.
21. As a platform engineer, I want ConfigMaps, Secrets, permissions, autoscalers and policies left out and counted, and drawn with `--all`, so that the diagram stays readable.
22. As a platform engineer, I want custom types that aren't understood counted in the summary, so that I know what the diagram lacks.
23. As a Helm user, I want to import a chart folder with my values files and `--set`, so that the diagram shows my configuration rather than the defaults.
24. As a Helm user, I want a chart whose dependencies aren't downloaded to stop with the command that fetches them, so that I never get half a diagram.
25. As a Helm user, I want hooks and chart tests left out, so that only what keeps running is drawn.
26. As a Kustomize user, I want each overlay drawn, side by side, and not the base they share, so that I can compare environments.
27. As a user with a mixed repository, I want to pick charts, overlays or manifests with `--root`, so that I can draw one at a time.
28. As a user without Helm or kubectl, I want to be told plainly which one is missing, so that I know what to install.

### Both

29. As a reader, I want one "Users" cloud joined to everything published outside, labelled with the port or host, so that I can see how people get in.
30. As a developer, I want ports bound only to my machine ignored there, so that a local database doesn't look public.
31. As an author, I want my labels, colours, positions, deletions and additions kept when I import again, so that I can finish the diagram by hand.
32. As an author, I want to be stopped if I import another type over a diagram, so that I don't lose it by a slip.
33. As a security-minded user, I want no environment value, password or Secret in the diagram, its record or the summary, so that I can commit them.
34. As a security-minded user, I want importing never to contact a cluster, start a container or download anything, so that it is safe on any repository.
35. As a user of the library, I want each import type to be one function, so that I can use it from my own tools.

## Implementation Decisions

### Shared

- Each import type produces the existing infrastructure structure. Writing and updating Source is unchanged, except that the record now says which import type made it. A record from another type stops the import; one that says nothing is Terraform's.
- With several roots each is a `zone` named after its folder, side by side. With one there is no zone.
- **Known images** decide a Node's Entity type and Icon, by the image's name without registry or tag: databases, caches, queues, proxies and buckets get theirs, and anything else is a `container`, with an Icon where its product has one. An image is known by a table, so adding one is one entry.
- **Which service a value names:** the host of a URL, or `name:port`, anywhere in the value; a bare name only if the variable's own name says it is an address (`DB_HOST`, `REDIS_URL`). User names and passwords in URLs are removed before looking. Only names of services being imported can match, and only the match is kept.
- Two things joined for several reasons get one Link. What one names in its settings decides the direction over the order they start in. If each names the other the Link is `<-->`.
- Links whose only reason is a telemetry setting (`OTEL_…`, `SENTRY_…` and the like) are left out unless `--all-links` is given, and counted: every service may have one.
- "Users" is one `cloud`, outside every root, drawn only if something is joined to it.
- YAML is read with the `yaml` package. A Compose file or manifest that isn't valid YAML stops the run, names the file and writes nothing.

### Docker Compose

- Each project is a `rack` called "Docker host" holding a `subnet` for each network in use. A service with host networking, or none, stands on the host. One that borrows another service's network stands where that one does, with a line.
- A folder is a project if it has a file with one of Compose's standard names. `--file` replaces those for the folder given; several are merged in order.
- Merging follows Docker's rules, including `!reset` and `!override`. Variables come from the project's `.env` and defaults in the file, never from the shell, so that the same files always give the same diagram. `COMPOSE_FILE` and `COMPOSE_PROFILES` in `.env` are honoured.
- Volumes are `nas` Nodes on the host, joined by plain lines. `deploy.replicas` or `scale` becomes `×3`.
- `--all` draws mounted folders too.

### Kubernetes

- `cluster`, then a `zone` for each namespace, then workloads. What names no namespace is in `default`, or in `--namespace`.
- A workload is known by the image of the container it is named after, or else its first. Bare Pods and ReplicaSets are drawn; Jobs are not, as they end.
- More than one replica becomes `×3`; one that an autoscaler sets becomes `×N`.
- A Service is found by its selector and never drawn, except as part of a Link's label, such as `web :80`.
- An Ingress, Gateway, or route with no Gateway among the files is a `load-balancer`, labelled with its host if it has just one. Users are joined to each, and straight to a workload whose Service is of type LoadBalancer.
- Volume claims, including a StatefulSet's templates, are `nas` Nodes. Volumes that live and die with a Pod, and folders on the machine, aren't drawn.
- Secrets are never read for names of services. ConfigMaps are, when a workload uses them.

### Finding roots

- A folder with a `Chart.yaml` is a chart, unless it is a library or inside another chart. A folder with a kustomization is an overlay, unless another uses it. All other manifests together are one root.

### Running Helm and kubectl

- Charts are rendered by the user's own `helm template`, and overlays by `kubectl kustomize`. This is the one exception to only reading files.
- They are started directly rather than through a shell, given no cluster configuration, and have their network access pointed nowhere. A kustomization that names something remote stops the run before `kubectl` starts, saying what to download.

### The command

| Option | Applies to | Does |
|---|---|---|
| `-f, --file <file>` | Compose | Use this file in place of the standard ones; repeatable |
| `--profile <name>` | Compose | Include this profile's services; repeatable |
| `--values <file>`, `--set <name=value>` | Helm | Chart values; repeatable |
| `--namespace <name>` | Kubernetes | Where things that name no namespace go |

`--output`, `--root`, `--all`, `--all-links`, `--dry-run` and `--force` work for every type. An option that doesn't apply to the type given is refused.

## Testing Decisions

- One seam, the one there is: the public library, a folder in and Mariner text out. Tests say what a person would see in the diagram, not how it was worked out, and every result goes through Mariner's own `parse`. The existing Terraform tests are the pattern.
- Small fixtures for each type: a stack with networks, a proxy, a database, a profile and an override; manifests with routes and ConfigMaps; a small chart; a base with two overlays. Each fixture with a password checks that it isn't in the diagram or record. Updating is tested once per type, as its rules are shared.
- Helm and Kustomize tests run the real programs, and are skipped, saying so, where they aren't installed.
- `pnpm samples` gains, at pinned commits: a few of Docker's `awesome-compose` stacks (all forty together take Mariner four minutes to lay out) and its voting app; Google's microservices demo; and the OpenTelemetry demo and Prometheus stack charts, whose dependencies the sample script downloads.
- The author's own Postiz and WordPress stacks are tried by hand and stay out of the repository.
- Each sample's diagram is drawn and looked at.

This can't prove that a diagram matches what is running, or that a chart renders the same with values that weren't given.

## Out of Scope

- Reading a live cluster or Docker engine.
- Argo CD and Flux applications, and operators' own types such as database clusters.
- Helmfile, Skaffold, Tilt, Jsonnet and CDK8s.
- Charts from a registry or repository that aren't on disk.
- Swarm settings other than replicas.
- AWS and Google Cloud Terraform, which come next.

## Further Notes

- Drawing every relationship buried the Azure samples until permission, security group and private DNS Links were hidden. If one kind of Link does the same here, it is to be hidden behind `--all-links` too, and this spec updated. Telemetry was the first.
- `docker compose config` gave the same services, networks, ports, volumes and variables as this reader for 48 real stacks when it was built.
