# Install

Get the `mariner-import` command working. It takes a few minutes, and every other quick start begins here.

## What you need

| | Needed for |
|---|---|
| [Node](https://nodejs.org) 22.18 or later | everything |
| [pnpm](https://pnpm.io/installation) | installing |
| [Helm](https://helm.sh/docs/intro/install/) | [Helm charts](/importers/helm) only |
| [kubectl](https://kubernetes.io/docs/tasks/tools/) | [Kustomize overlays](/importers/kustomize) only |

You do not need Terraform, Docker, a cluster or a cloud account. Drawing [live Azure](/importers/azure) needs someone who can run its commands with `az`.

## Get the code

The importer is not on npm yet, so it runs from its repository:

```sh
git clone https://github.com/IORoot/mariner-importer.git ~/mariner-importer
pnpm --dir ~/mariner-importer install
```

## Give the command a name

Add this line to your shell's startup file: `~/.zshrc`, `~/.bashrc` or `~/.config/fish/config.fish`.

```sh
alias mariner-import="node ~/mariner-importer/src/cli.ts"
```

Open a new terminal and check it:

```sh
mariner-import --help
```

It prints the [options](/reference/command). These docs use `mariner-import` everywhere. In a script, where aliases don't work, write `node ~/mariner-importer/src/cli.ts` instead.

## Update it

```sh
git -C ~/mariner-importer pull
pnpm --dir ~/mariner-importer install
```

## Next

Draw something: [Terraform](/quick-start/terraform), [Docker Compose](/quick-start/docker-compose) or [Kubernetes](/quick-start/kubernetes). To see the whole idea in one sitting, follow the [tutorial](/tutorial).
