# Documentation site for Mariner importer

This branch holds only the documentation site, built with [VitePress](https://vitepress.dev). The importer's code is on `main`. The two share no history, so do not merge one into the other.

The checks run the importer itself, so keep a checkout of `main` beside this one, as `../mariner-importer`, with its packages installed. `MARINER_IMPORTER` says where it is if it is somewhere else. Helm and kubectl are needed too.

| Command | Does |
|---|---|
| `npm ci` | Installs |
| `npm run dev` | Shows the site while you write |
| `npm run examples` | Runs every import the docs show, and saves what it gives in `examples/out/` |
| `npm run pictures` | Draws the diagrams that have changed, or all of them after a `mariner-js` upgrade, in headless Chrome |
| `npm run build && npm run check` | Builds the site and checks it against the importer |

The commands, summaries and diagrams in the pages are never typed in: add a run to `checks/runs.mjs`, then include what it saves.

Every push to this branch builds the site and publishes it to <https://ioroot.github.io/mariner-importer/>, once GitHub Pages is on for the repository.
