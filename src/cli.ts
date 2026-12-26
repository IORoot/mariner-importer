#!/usr/bin/env node
/** The `mariner-import` command. */
import { existsSync, realpathSync } from "node:fs";
import { mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { RESULT_FILES, SCRIPT_MARK } from "./azure/commands.ts";
import {
  type AzureOptions,
  azureCommands,
  type Diagram,
  type Imported,
  importAzure,
  importCompose,
  ImportError,
  importKubernetes,
  importTerraform,
  type ImportType,
  MoreAzureResults,
  readRecord,
  writeRecord,
} from "./index.ts";

const HELP = `Usage: mariner-import <terraform|compose|kubernetes|azure> <folder> [options]
       mariner-import azure --commands <folder> [options]

Reads a folder of infrastructure code, or of Azure results, and writes a Mariner diagram of it.
Run it again to update the diagram: your own changes to it are kept. It never deploys anything,
uses credentials or goes online.

  -o, --output <file>       The diagram to create or update; without it, the diagram is printed
      --root <folder>       Import only this root, given from <folder>; repeatable; not azure
      --all-links           Draw the links that are usually too many to read
      --all                 Draw the plumbing too, and all links
      --dry-run             Say what would change and write nothing
      --force               Replace a diagram, losing your changes, or old Azure results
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
      --namespace <name>    Where whatever names no namespace goes

Azure: the importer never runs az. It writes commands that only read, for you to run, then draws the folder.
--types and the two after it narrow the commands or the folder. At a terminal, a folder with none of them asks what to draw.
      --commands <folder>       Write commands.sh and plan.json there, and run nothing
      --types <a,b>             Only these types, such as vm,nsg
      --resource-group <name>   Only this resource group; repeatable
      --subscription <id>       Only this subscription; repeatable
      --partial                 Draw a folder that hasn't all the results
      --group-by <how>          What things stand in: network (the default) or resource-group`;

/** The options that only some import types have. */
const ONLY = {
  "var-file": "terraform",
  var: "terraform",
  file: "compose",
  profile: "compose",
  values: "kubernetes",
  set: "kubernetes",
  namespace: "kubernetes",
  commands: "azure",
  types: "azure",
  "resource-group": "azure",
  subscription: "azure",
  partial: "azure",
  "group-by": "azure",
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
  // What has gone from Azure may only be out of the user's reach, so every removal is named.
  const mostRemoved = record.importType === "azure" ? Number.POSITIVE_INFINITY : undefined;
  const drawn = (all: Readonly<Record<string, { readonly deleted?: true }>>) =>
    Object.values(all).filter((one) => !one.deleted).length;
  const { added, removed, changed, kept, unread } = changes;
  return [
    `${drawn(record.nodes)} nodes and ${drawn(record.links)} links.`,
    ...(isUpdate && !added.length && !removed.length && !changed.length ? ["Nothing has changed."] : []),
    ...list("Added", added),
    // Only Azure's diagrams are arranged, and only when new.
    ...(isUpdate && added.length && record.importType === "azure"
      ? [
          "What was added isn't arranged with the rest. --force redraws the diagram, and loses what you changed by hand.",
        ]
      : []),
    ...list("Removed", removed, mostRemoved),
    ...list("Changed", changed),
    ...list("Still left out, as you deleted them", kept),
    ...(unread.length ? [`${unread.length} kept as they were, as they weren't read.`] : []),
    ...list("Drawn as plain shapes, as Mariner has no type for them", counts(notes.plain)),
    ...list("Not drawn", counts(notes.leftOut)),
    ...list("Warnings", notes.warnings, 30),
    ...(notes.footnote ? [notes.footnote] : []),
  ].join("\n");
};

/** All of it or none of it, even if stopped half way. */
const save = async (path: string, text: string) => {
  await writeFile(`${path}.tmp`, text);
  await rename(`${path}.tmp`, path);
};

const isTheirScript = async (path: string) => existsSync(path) && !(await readFile(path, "utf8")).includes(SCRIPT_MARK);

/** Puts the commands for the rest where the first ones were. The results are left as they are. */
const askForRest = async (folder: string, error: MoreAzureResults, isDryRun: boolean): Promise<never> => {
  const script = join(folder, "commands.sh");
  if (isDryRun)
    throw new ImportError(`${error.message} Without --dry-run, ${script} is rewritten with the commands for the rest.`);
  if (await isTheirScript(script))
    throw new ImportError(`${error.message} ${script} is one the importer didn't write, so it was left. Move it away.`);
  await save(script, error.script);
  throw new ImportError(
    `${error.message} ${script} now has only the commands for the rest. Run sh ${script} where az is logged in, then import the folder again. Or draw what there is with --partial.`,
  );
};

/** Writes the script and its plan, unless that would mix them with results that are there already. */
const writeCommands = async (folder: string, commands: ReturnType<typeof azureCommands>, force: boolean) => {
  const script = join(folder, "commands.sh");
  const there = existsSync(folder) ? await readdir(folder) : [];
  if (!force) {
    const results = there.filter((name) => RESULT_FILES.includes(name));
    const isTheirs = await isTheirScript(script);
    if (results.length || isTheirs)
      throw new ImportError(
        `${folder} already holds ${(results.length ? results : ["commands.sh"]).join(", ")}. Give another folder, or --force to replace them.`,
      );
  }
  await mkdir(folder, { recursive: true });
  // Old results mustn't be taken for new ones, if a command is skipped.
  for (const file of commands.files) await rm(join(folder, file), { force: true });
  await save(join(folder, "plan.json"), commands.plan);
  await save(script, commands.script);
};

/** Where the person is, if there is one. */
export interface Terminal {
  readonly input: NodeJS.ReadableStream;
  readonly output: NodeJS.WritableStream;
}

/** Lists what there is, all ticked, and gives back what was unticked. */
const picker =
  ({ input, output }: Terminal): NonNullable<AzureOptions["pick"]> =>
  async (choices) => {
    const unticked = new Set<number>();
    const lines = createInterface({ input, output });
    // Ctrl-C leaves the list, as Ctrl-D does.
    lines.on("SIGINT", () => lines.close());
    const typed = lines[Symbol.asyncIterator]();
    try {
      for (;;) {
        const listed = choices.map(({ of, name, count }, at) => {
          const title = of === choices[at - 1]?.of ? "" : of === "type" ? "Types\n" : "Resource groups\n";
          return `${title}  ${at + 1} [${unticked.has(at) ? " " : "x"}] ${name} (${count})`;
        });
        output.write(`${listed.join("\n")}\n`);
        // Written rather than prompted: input that has ended closes `lines` with answers still to be read.
        output.write("Numbers to untick or tick, or Enter to draw: ");
        const { done, value } = await typed.next();
        if (done) throw new ImportError("The list was left, so nothing was drawn.");
        if (!value.trim()) return choices.filter((_, at) => unticked.has(at));
        for (const word of value.split(/[\s,]+/)) {
          const at = Number(word) - 1;
          if (choices[at] && !unticked.delete(at)) unticked.add(at);
        }
      }
    } finally {
      lines.close();
    }
  };

export const run = async (
  args: readonly string[],
  terminal: Terminal | undefined = process.stdin.isTTY && process.stderr.isTTY
    ? { input: process.stdin, output: process.stderr }
    : undefined,
): Promise<number> => {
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
      commands: { type: "string" },
      types: { type: "string", multiple: true },
      "resource-group": { type: "string", multiple: true },
      subscription: { type: "string", multiple: true },
      partial: { type: "boolean" },
      "group-by": { type: "string" },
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
  if (!kind || (!folder && kind !== "azure") || extra.length) {
    console.error(HELP);
    return 2;
  }
  if (kind !== "terraform" && kind !== "compose" && kind !== "kubernetes" && kind !== "azure")
    throw new ImportError(`"${kind}" can't be imported. "terraform", "compose", "kubernetes" and "azure" can.`);
  for (const [option, only] of Object.entries(ONLY))
    if (values[option as keyof typeof ONLY] !== undefined && only !== kind)
      throw new ImportError(`--${option} is only for ${only}.`);

  const groupBy = values["group-by"];
  if (groupBy !== undefined && groupBy !== "network" && groupBy !== "resource-group")
    throw new ImportError(`--group-by takes network or resource-group, not "${groupBy}".`);

  const narrowing = {
    types: (values.types ?? []).flatMap((one) => one.split(",")).filter(Boolean),
    resourceGroups: values["resource-group"] ?? [],
    subscriptions: values.subscription ?? [],
  };
  if (kind === "azure" && values.commands !== undefined) {
    if (folder !== undefined) throw new ImportError("Give azure a folder of results or --commands, not both.");
    for (const option of ["output", "root", "all", "all-links", "partial", "group-by"] as const)
      if (values[option] !== undefined) throw new ImportError(`--${option} doesn't apply to --commands.`);
    const commands = azureCommands(narrowing);
    if (values["dry-run"]) {
      console.log(commands.script.trimEnd());
      console.error("Nothing was written.");
      return 0;
    }
    await writeCommands(values.commands, commands, values.force ?? false);
    console.error(
      `Wrote ${join(values.commands, "commands.sh")}, with ${commands.files.length} commands that only read.\nRead it, then run it where az is logged in: sh ${join(values.commands, "commands.sh")}`,
    );
    return 0;
  }
  if (kind === "azure") {
    if (folder === undefined) throw new ImportError("azure needs a folder of results, or --commands <folder>.");
    if (values.root) throw new ImportError("--root doesn't apply to azure.");
  }
  // Only --commands does without one.
  if (folder === undefined) return 2;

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
    kind === "azure"
      ? await importAzure(
          folder,
          {
            ...common,
            ...narrowing,
            ...(groupBy && { groupBy }),
            partial: values.partial ?? false,
            ...(terminal && { pick: picker(terminal) }),
          },
          existing,
        ).catch((error: unknown) => {
          if (error instanceof MoreAzureResults) return askForRest(folder, error, values["dry-run"] ?? false);
          throw error;
        })
      : kind === "terraform"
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
