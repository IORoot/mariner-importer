# Mariner importer

Infrastructure code → Mariner diagrams. Design spec: `docs/superpowers/specs/2026-12-23-mariner-importer-design.md`. Words such as Node, Object, Platform and Link are used as Mariner's `GLOSSARY.md` defines them.

- `src/infrastructure.ts` is the seam: import types produce it, `src/diagram/` draws it. Neither side knows of the other.
- A new Azure type is usually one word in the tables in `src/terraform/azure/types.ts`. Which way things join is in `draw.ts`.
- `.samples/` is other people's code, downloaded by `pnpm samples`. Read it, never run it.
- Run `pnpm samples` as well as `pnpm test` after changing the evaluator or the Azure rules, and read the diagrams it leaves in `output/`.
- Mariner's own `parse` routes every Link, which is slow past 100 of them; `src/diagram/check.ts` is why imports aren't.
