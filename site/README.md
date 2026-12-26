# Documentation site for Mariner importer

The documentation site, built with [VitePress](https://vitepress.dev). It is in the importer's repository, and its checks run the importer in the folder above, so install that with `pnpm install` first. `MARINER_IMPORTER` names another checkout. Helm and kubectl are needed too.

| Command | Does |
|---|---|
| `npm ci` | Installs |
| `npm run dev` | Shows the site while you write |
| `npm run examples` | Runs every import the docs show, and saves what it gives in `examples/out/` |
| `npm run build && npm run check` | Builds the site and checks it against the importer |

The commands, summaries and diagrams in the pages are never typed in: add a run to `checks/runs.mjs`, then include what it saves.

Every push to this branch builds the site and publishes it to <https://ioroot.github.io/mariner-importer/>, once GitHub Pages is on for the repository.
