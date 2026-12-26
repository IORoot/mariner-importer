# Choose an importer

You have infrastructure code, or something running in Azure, and want to know which command reads it, and whether it can.

| You have | Command | It needs | Page |
|---|---|---|---|
| `.tf` files for Azure | `mariner-import terraform` | nothing else | [Terraform](/importers/terraform) |
| `compose.yaml` or `docker-compose.yml` | `mariner-import compose` | nothing else | [Docker Compose](/importers/docker-compose) |
| YAML or JSON with `kind: Deployment` in it | `mariner-import kubernetes` | nothing else | [Kubernetes manifests](/importers/kubernetes) |
| a folder with a `Chart.yaml` | `mariner-import kubernetes` | `helm` | [Helm charts](/importers/helm) |
| a folder with a `kustomization.yaml` | `mariner-import kubernetes` | `kubectl` | [Kustomize overlays](/importers/kustomize) |
| something running in Azure | `mariner-import azure` | you to run its commands with `az` | [Azure](/importers/azure) |

Every command has the same shape:

```sh
mariner-import terraform ./infra -o infra.mariner
```

There is no `helm` or `kustomize` command. `kubernetes` works out what each folder is, and can draw all three in one diagram.

## What each one draws

| | Terraform | Docker Compose | Kubernetes, Helm, Kustomize | Azure |
|---|---|---|---|---|
| **Platforms** | subscriptions, resource groups, networks, subnets | Docker host, networks | cluster, namespaces | subscriptions, resource groups, networks, subnets |
| **Objects** | resources that stand by themselves | services, named volumes | workloads, ways in, volume claims | what is running, with a machine's parts beside it |
| **Links** | references, role assignments, peerings | settings, `depends_on`, `links`, volumes | routes, settings, volumes | ids that resources hold, role assignments |
| **People outside** | not drawn | published ports | routes and load balancers | not drawn |
| **Hidden unless asked for** | permissions, security groups, private DNS | telemetry, mounted folders | telemetry, ConfigMaps, Secrets, Jobs | permissions, security groups, private DNS |

## Which options each one has

[The options for every import type](/reference/command#every-import-type), such as `--output` and `--root`, are in the reference. These belong to one importer:

| Option | Terraform | Docker Compose | Kubernetes | Helm | Kustomize |
|---|---|---|---|---|---|
| [`--var-file`](/importers/terraform#var-file) | ✓ | | | | |
| [`--var`](/importers/terraform#var) | ✓ | | | | |
| [`--file`](/importers/docker-compose#file) | | ✓ | | | |
| [`--profile`](/importers/docker-compose#profile) | | ✓ | | | |
| [`--namespace`](/importers/kubernetes#namespace) | | | ✓ | ✓ | ✓ |
| [`--values`](/importers/helm#values) | | | | ✓ | |
| [`--set`](/importers/helm#set) | | | | ✓ | |

[Azure's options](/importers/azure#options) are on its own page. An option given to the wrong importer is refused, rather than ignored.

## What can't be imported yet

- Terraform for AWS or Google Cloud. The resources are counted, but not drawn.
- `.tf.json` files, Terraform plans and state files, and Terragrunt.
- Bicep, ARM templates, CloudFormation, Pulumi and Ansible.
- What is really running, in a cluster, Docker or a cloud other than Azure.

You can write your own import type in TypeScript: see [`importInfrastructure`](/reference/library#importInfrastructure).
