/** Reads what running the commands left in a folder. The files are untrusted: nothing in them is taken on trust. */
import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { ImportError } from "../infrastructure.ts";
import { azureCommands, RESULT_FILES } from "./commands.ts";

/** One thing as Azure describes it. Only that it is an object is certain. */
export type Row = Readonly<Record<string, unknown>>;

export interface Results {
  readonly subscriptions: readonly Row[];
  readonly groups: readonly Row[];
  /** The roles that apps and services have, and the names of the roles there are. */
  readonly assignments: readonly Row[];
  readonly roles: readonly Row[];
  /** Each row of the other files, and how it was asked for: only to place or join something else, or by name. */
  readonly rows: readonly ({ readonly row: Row; readonly isUnchosen?: boolean } & Asked)[];
  /** The words given to `--types` when the commands were written. */
  readonly types: readonly string[];
  /** Fittings that were chosen by name, so are drawn. */
  readonly fittings?: ReadonlySet<string>;
  /** The files that count as not read, each with why. */
  readonly unread: readonly (readonly [file: string, why: string])[];
  /** What `plan.json` says was asked for by each command that finished. */
  readonly finished: readonly Row[];
  /** Every command there is was asked for, of everything, and finished. */
  readonly isWhole: boolean;
  /** `plan.json` says what was asked for. */
  readonly hasPlan: boolean;
}

interface Asked {
  readonly isNeededOnly: boolean;
  readonly isNamed: boolean;
}

export const asRow = (value: unknown): Row =>
  value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Row) : {};
export const asRows = (value: unknown): Row[] => (Array.isArray(value) ? value.map(asRow) : []);
export const asText = (value: unknown): string | undefined => (typeof value === "string" && value ? value : undefined);

const parsed = async (path: string): Promise<{ readonly json: unknown } | { readonly why: string }> => {
  let text: string;
  try {
    text = await readFile(path, "utf8");
  } catch (error) {
    return { why: (error as { code?: string }).code === "ENOENT" ? "is missing" : "can't be opened" };
  }
  if (!text.trim()) return { why: "is empty" };
  try {
    // Windows shells may start a file with a byte order mark.
    return { json: JSON.parse(text.replace(/^\uFEFF/, "")) };
  } catch {
    return { why: "isn't JSON" };
  }
};

interface Planned {
  readonly file: string;
  readonly isNeededOnly: boolean;
  readonly isNamed: boolean;
  /** Its entry in `plan.json`, if that is where it came from. */
  readonly asked?: Row;
}

/** What `plan.json` says was asked for, or else what the commands ask for when nothing narrows them. */
const planned = async (
  folder: string,
): Promise<{
  readonly files: readonly Planned[];
  readonly isNarrowed: boolean;
  readonly types: readonly string[];
}> => {
  const plan = await parsed(join(folder, "plan.json"));
  const json = "json" in plan ? asRow(plan.json) : {};
  // Only our own file names, whatever the plan says.
  const files = asRows(json.results).flatMap((asked) => {
    const file = asText(asked.file);
    return file && RESULT_FILES.includes(file)
      ? [{ file, isNeededOnly: asked.neededOnly === true, isNamed: asked.named === true, asked }]
      : [];
  });
  const isNarrowed =
    json.subscriptions !== undefined ||
    files.some(({ asked }) => asked.resourceGroups || asked.notResourceGroups || asked.neededOnly) ||
    azureCommands().files.some((file) => !files.some((one) => one.file === file));
  return {
    files: files.length ? files : azureCommands().files.map((file) => ({ file, isNeededOnly: false, isNamed: false })),
    isNarrowed,
    types: Array.isArray(json.types) ? json.types.flatMap((one) => asText(one) ?? []) : [],
  };
};

export const readResults = async (folder: string): Promise<Results> => {
  const isFolder = await stat(folder).then(
    (one) => one.isDirectory(),
    () => false,
  );
  if (!isFolder) throw new ImportError(`There is no folder at ${folder}.`);
  let subscriptions: Row[] = [];
  let groups: Row[] = [];
  let assignments: Row[] = [];
  let roles: Row[] = [];
  const short: (readonly [string, string])[] = [];
  const rows: ({ row: Row } & Asked)[] = [];
  const unread: (readonly [string, string])[] = [];
  const unfinished: string[] = [];
  const finished: Row[] = [];
  let read = 0;
  const { files, isNarrowed, types } = await planned(folder);
  for (const { file, isNeededOnly, isNamed, asked } of files) {
    const result = await parsed(join(folder, file));
    if ("why" in result) {
      unread.push([file, result.why]);
      continue;
    }
    // `az account list` prints an array; `az graph query` an object with the rows in `data`.
    const isAccounts = file === "subscriptions.json";
    const data = isAccounts ? result.json : asRow(result.json).data;
    if (!Array.isArray(data)) {
      unread.push([file, "doesn't hold results"]);
      continue;
    }
    // Azure can cut a result short and give no token for the rest.
    const { total_records: total, skip_token: token } = asRow(result.json);
    if (token == null && typeof total === "number" && total > data.length) {
      unread.push([file, "doesn't hold every result"]);
      continue;
    }
    read++;
    // Missing role names only cost labels, so they don't stop the import.
    const isCut = asRow(result.json).skip_token != null;
    if (isCut && file === "role-names.json") short.push([file, "doesn't hold every result"]);
    else if (isCut) unfinished.push(file);
    if (asked && !isCut) finished.push(asked);
    if (isAccounts) subscriptions = asRows(data);
    else if (file === "resource-groups.json") groups = asRows(data);
    else if (file === "role-assignments.json") assignments = asRows(data);
    else if (file === "role-names.json") roles = asRows(data);
    else for (const row of asRows(data)) rows.push({ row, isNeededOnly, isNamed });
  }
  if (!read)
    throw new ImportError(
      `There are no results in ${folder}. Run sh ${join(folder, "commands.sh")} where az is logged in, then import the folder.`,
    );
  if (unfinished.length)
    throw new ImportError(
      `${unfinished.join(", ")} stopped before the last result, and fetching the rest isn't built yet. Ask for less, with --commands and --types or --resource-group, and run the commands again.`,
    );
  const isWhole = !isNarrowed && finished.length === files.length;
  const hasPlan = files.some((one) => one.asked);
  unread.push(...short);
  return { subscriptions, groups, assignments, roles, rows, types, unread, finished, isWhole, hasPlan };
};
