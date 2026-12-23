# Draw one diagram per environment

Make a diagram of production and another of staging, from the same code. Each has its own command, its own file, and its own edits.

It assumes you know that [one diagram has one import](/learn/keeping-up-to-date#one-import).

## Terraform with a variables file for each

```sh
for environment in staging production; do
  mariner-import terraform infra \
    --var-file "infra/$environment.tfvars" \
    -o "docs/$environment.mariner"
done
```

See [`--var-file`](/importers/terraform#var-file).

## Terraform with a folder for each

```sh
mariner-import terraform environments --root staging -o docs/staging.mariner
mariner-import terraform environments --root production -o docs/production.mariner
```

## Docker Compose with a file for each

```sh
mariner-import compose . -f compose.yaml -f compose.staging.yaml -o docs/staging.mariner
mariner-import compose . -f compose.yaml -f compose.production.yaml -o docs/production.mariner
```

See [`--file`](/importers/docker-compose#file).

## A Helm chart with values for each

```sh
mariner-import kubernetes chart --values values/staging.yaml -o docs/staging.mariner
mariner-import kubernetes chart --values values/production.yaml -o docs/production.mariner
```

See [`--values`](/importers/helm#values).

## A Kustomize overlay for each

```sh
mariner-import kubernetes deploy --root overlays/staging -o docs/staging.mariner
mariner-import kubernetes deploy --root overlays/production -o docs/production.mariner
```

## All of them in one diagram

If each environment has a folder of its own, import the parent without `--root`, and they are drawn side by side:

```sh
mariner-import kubernetes deploy -o docs/environments.mariner
```

This doesn't work for variables files, Compose files or Helm values, as each import has one set of those.
