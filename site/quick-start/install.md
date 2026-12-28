# Install

Get the `mariner-import` command working. It takes a few minutes, and every other quick start begins here.

## What you need

| | Needed for |
|---|---|
| [Node](https://nodejs.org) 22.18 or later | everything |
| [Helm](https://helm.sh/docs/intro/install/) | [Helm charts](/importers/helm) only |
| [kubectl](https://kubernetes.io/docs/tasks/tools/) | [Kustomize overlays](/importers/kustomize) only |

You do not need Terraform, Docker, a cluster or a cloud account. Drawing [live Azure](/importers/azure) needs someone who can run its commands with `az`.

## Install the command

```sh
npm install -g mariner-importer
mariner-import --help
```

It prints the [options](/reference/command).

## Update it

```sh
npm install -g mariner-importer@latest
```

## Next

Draw something: [Terraform](/quick-start/terraform), [Docker Compose](/quick-start/docker-compose) or [Kubernetes](/quick-start/kubernetes). To see the whole idea in one sitting, follow the [tutorial](/tutorial).
