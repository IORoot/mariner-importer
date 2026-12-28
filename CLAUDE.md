# Mariner importer

Infrastructure code → Mariner diagrams. Design specs are in `docs/superpowers/specs/`. Words such as Node, Object, Platform and Link are used as Mariner's `GLOSSARY.md` defines them; the importer's own words are in `GLOSSARY.md` here.

- `src/infrastructure.ts` is the seam: import types produce it, `src/diagram/` draws it. Neither side knows of the other.
- A new Azure type is usually one word in each of the two tables in `src/azure/types.ts`: Terraform's name and Azure's own. Which way Terraform resources join is in `src/terraform/azure/draw.ts`.
- `src/containers/` is what Compose and Kubernetes share. A new image is one entry in `images.ts`; how a setting is found to name another service is in `hosts.ts`.
- A Link that every service would have goes behind `--all-links`, or it buries the rest.
- `.samples/` is other people's code, downloaded by `pnpm samples`. Read it, never run it.
- Run `pnpm samples` as well as `pnpm test` after changing how anything is read or drawn, and read the diagrams it leaves in `output/`.
- Mariner's own `parse` routes every Link, which is slow past 100 of them; `src/diagram/check.ts` is why imports aren't.

## Changelog

A change that a user would notice adds one line to the `Unreleased` section of `CHANGELOG.md` in the same pull request, under `New features`, `Bug fixes` or `Changes`. For internal work, put `Changelog: none` on a line of its own in a commit message; otherwise CI lists the commit messages. To release, run the `Release` workflow by hand with the version and one short sentence. It publishes to npm, tags and creates the GitHub Release.
