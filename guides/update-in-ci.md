# Update a diagram in CI

Have GitHub Actions import the code on every push, and commit the diagram if it changed. Nobody has to remember to do it.

It assumes that you have imported the diagram once by hand, and committed it with its [import record](/learn/keeping-up-to-date#import-record). Your own edits are kept, as in any other [update](/learn/keeping-up-to-date#update).

## Write the command down

Put the import in a script in your repository, so that people and CI run the same one. Save this as `diagram.sh`:

```sh
#!/bin/sh
# Updates the diagram of the infrastructure. IMPORTER is where mariner-importer is.
node "${IMPORTER:-$HOME/mariner-importer}/src/cli.ts" terraform infra \
  --var-file infra/production.tfvars \
  -o docs/infra.mariner
```

## Commit the diagram when it changes

Save this as `.github/workflows/diagram.yml`:

```yaml
name: Diagram

on:
  push:
    branches: [main]
    paths: ["infra/**"]

permissions:
  contents: write

jobs:
  update:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
      - uses: actions/checkout@v7
        with:
          repository: IORoot/mariner-importer
          path: .importer
      - uses: actions/setup-node@v7
        with:
          node-version: 24
      - run: npx --yes pnpm@10 --dir .importer install --prod
      - run: sh diagram.sh
        env:
          IMPORTER: .importer
      - name: Commit the diagram if it changed
        run: |
          git add docs/infra.mariner docs/infra.mariner.import.json
          git diff --cached --quiet && exit 0
          git config user.name "github-actions[bot]"
          git config user.email "41898282+github-actions[bot]@users.noreply.github.com"
          git commit -m "Update the infrastructure diagram"
          git push
```

Change `infra` and `docs/infra.mariner` to your own paths.

The importer has no releases yet, so this uses the newest version. To stay on one version, add `ref:` with a commit under `repository:`.

GitHub's Ubuntu runners have `helm` and `kubectl`, so [charts](/importers/helm) and [overlays](/importers/kustomize) work without another step. If a chart has dependencies, run `helm dependency update` before the import.

## Or refuse a change that forgets the diagram

If nothing may push to `main`, check pull requests instead. Use `on: pull_request`, set `contents: read`, and replace the last step with this:

```yaml
      - name: Check that the diagram is up to date
        run: |
          git add docs/infra.mariner docs/infra.mariner.import.json
          git diff --cached --exit-code
```

It fails, and shows the difference, if someone changed the code without running `diagram.sh`.

## On another CI service

The importer needs Node 22.18 or later, and the files. It uses no secrets and no network. The [exit code](/reference/command#exit-codes) is 0 if the import worked, whether or not anything changed.
