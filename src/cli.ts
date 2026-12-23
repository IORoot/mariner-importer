#!/usr/bin/env node
/** The `mariner-import` command. */
import { existsSync, realpathSync } from "node:fs";
import { readFile, rename, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import {
  type Diagram,
  type Imported,
  importCompose,
  ImportError,
  importKubernetes,
  importTerraform,
  type ImportType,
  readRecord,
  writeRecord,
} from "./index.ts";

const HELP = `Usage: mariner-import <terraform|compose|kubernetes> <folder> [options]

Reads a folder of infrastructure code and writes a Mariner diagram of it. Run it again to update the
diagram: your own changes to it are kept. It never deploys anything, uses credentials or goes online.

  -o, --output <file>       The diagram to create or update; without it, the diagram is printed
      --root <folder>       Import only this root, given from <folder>; repeatable
      --all-links           Draw the links that are usually too many to read
      --all                 Draw the plumbing too, and all links
      --dry-run             Say what would change and write nothing
      --force               Replace a diagram that has no import record
  -h, --help                Show this

Terraform
      --var-file <file>     Terraform variables; repeatable
      --var <name=value>    One Terraform variable; repeatable

Docker Compose
  -f, --file <file>         Use this file, given from <folder>, not the standard ones; repeatable
      --profile <name>      Include the services behind this profile; repeatable

Kubernetes manifests, Helm charts and Kustomize overlays
      --values <file>       Helm values; repeatable
      --set <name=value>    One Helm value; repeatable
      --namespace <name>    Where whatever names no namespace goes`;

/** The options that only some import types have. */
const ONLY = {
  "var-file": "terraform",
  var: "terraform",
  file: "compose",
  profile: "compose",
  values: "kubernetes",
  set: "kubernetes",
  namespace: "kubernetes",
} as const satisfies Record<string, ImportType>;

const list = (title: string, items: readonly string[], most = 12): string[] =>
  items.length
    ? [
        `${title}:`,
        ...items.slice(0, most).map((item) => `  ${item}`),
        ...(items.length > most ? [`  and ${items.length - most} more`] : []),
      ]
    : [];

const counts = (map: ReadonlyMap<string, number>): string[] =>
  [...map].sort(([a, x], [b, y]) => y - x || a.localeCompare(b)).map(([name, number]) => `${name} ×${number}`);

const summary = ({ record, changes, notes }: Imported, isUpdate: boolean): string => {
  const drawn = (all: Readonly<Record<string, { readonly deleted?: true }>>) =>
    Object.values(all).filter((one) => !one.deleted).length;
  const { added, removed, changed, kept } = changes;
  return [
    `${drawn(record.nodes)} nodes and ${drawn(record.links)} links.`,
    ...(isUpdate && !added.length && !removed.length && !changed.length ? ["Nothing has changed."] : []),
    ...list("Added", added),
    ...list("Removed", removed),
    ...list("Changed", changed),
    ...list("Still left out, as you deleted them", kept),
    ...list("Drawn as plain shapes, as Mariner has no type for them", counts(notes.plain)),
    ...list("Not drawn", counts(notes.leftOut)),
    ...list("Warnings", notes.warnings, 30),
  ].join("\n");
};

/** All of it or none of it, even if stopped half way. */
const save = async (path: string, text: string) => {
  await writeFile(`${path}.tmp`, text);
  await rename(`${path}.tmp`, path);
};

export const run = async (args: readonly string[]): Promise<number> => {
  const { values, positionals } = parseArgs({
    args: [...args],
    allowPositionals: true,
    options: {
      output: { type: "string", short: "o" },
      root: { type: "string", multiple: true },
      "var-file": { type: "string", multiple: true },
      var: { type: "string", multiple: true },
      file: { type: "string", short: "f", multiple: true },
      profile: { type: "string", multiple: true },
      values: { type: "string", multiple: true },
      set: { type: "string", multiple: true },
      namespace: { type: "string" },
      all: { type: "boolean" },
      "all-links": { type: "boolean" },
      "dry-run": { type: "boolean" },
      force: { type: "boolean" },
      help: { type: "boolean", short: "h" },
    },
  });
  const [kind, folder, ...extra] = positionals;
  if (values.help) {
    console.log(HELP);
    return 0;
  }
  if (!kind || !folder || extra.length) {
    console.error(HELP);
    return 2;
  }
  if (kind !== "terraform" && kind !== "compose" && kind !== "kubernetes")
    throw new ImportError(`"${kind}" can't be imported. "terraform", "compose" and "kubernetes" can.`);
  for (const [option, only] of Object.entries(ONLY))
    if (values[option as keyof typeof ONLY] !== undefined && only !== kind)
      throw new ImportError(`--${option} is only for ${only}.`);

  const { output } = values;
  const recordPath = `${output}.import.json`;
  let existing: Diagram | undefined;
  if (output && existsSync(output) && !values.force) {
    if (!existsSync(recordPath))
      throw new ImportError(
        `${output} wasn't made by an import, or has lost ${recordPath}. Use --force to replace it.`,
      );
    existing = {
      source: await readFile(output, "utf8"),
      record: readRecord(await readFile(recordPath, "utf8"), recordPath),
    };
  }
  const vars = (values.var ?? []).map((one) => {
    const at = one.indexOf("=");
    if (at < 1) throw new ImportError(`--var takes name=value, not "${one}".`);
    return [one.slice(0, at), one.slice(at + 1)] as const;
  });
  const common = {
    ...(values.root && { roots: values.root }),
    ...(values["all-links"] && { allLinks: true }),
    all: values.all ?? false,
  };
  const imported =
    kind === "terraform"
      ? await importTerraform(
          folder,
          { ...common, ...(values["var-file"] && { varFiles: values["var-file"] }), vars: Object.fromEntries(vars) },
          existing,
        )
      : kind === "compose"
        ? await importCompose(
            folder,
            {
              ...common,
              ...(values.file && { files: values.file }),
              ...(values.profile && { profiles: values.profile }),
            },
            existing,
          )
        : await importKubernetes(
            folder,
            {
              ...common,
              ...(values.values && { valueFiles: values.values }),
              ...(values.set && { set: values.set }),
              ...(values.namespace && { namespace: values.namespace }),
            },
            existing,
          );
  console.error(summary(imported, Boolean(existing)));
  if (values["dry-run"]) {
    console.error("Nothing was written.");
  } else if (output) {
    // The record goes first: with an old diagram it does less harm than the other way round.
    await save(recordPath, writeRecord(imported.record));
    await save(output, imported.source);
    console.error(`${existing ? "Updated" : "Wrote"} ${output}`);
  } else console.log(imported.source.trimEnd());
  return 0;
};

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  try {
    process.exitCode = await run(process.argv.slice(2));
  } catch (error) {
    const isTheirs = error instanceof ImportError || (error as { code?: string }).code?.startsWith("ERR_PARSE_ARGS");
    console.error(isTheirs ? (error as Error).message : error);
    process.exitCode = 1;
  }
}
