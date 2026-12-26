/** Reads what running the commands left in a folder. The files are untrusted: nothing in them is taken on trust. */
import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { ImportError } from "../infrastructure.ts";
import {
  type AzureCommandOptions,
  azureCommands,
  isSkipToken,
  type NextPage,
  nextPageScript,
  pageFile,
  RESULT_FILES,
} from "./commands.ts";

/** One thing as Azure describes it. Only that it is an object is certain. */
export type Row = Readonly<Record<string, unknown>>;

export interface Results {
  readonly subscriptions: readonly Row[];
  readonly groups: readonly Row[];
  /** The roles that apps and services have, and the names of the roles there are. */
  readonly assignments: readonly Row[];
  readonly roles: readonly Row[];
  /** The id and address of each public IP. */
  readonly publicIps: readonly Row[];
  /** Each row of the other files, and how it was asked for: only to place or join something else, or by name. */
  readonly rows: readonly ({
    readonly row: Row;
    readonly isUnchosen?: boolean;
    readonly isElsewhere?: boolean;
  } & Asked)[];
  /** The words given to `--types` when the commands were written. */
  readonly types: readonly string[];
  /** Fittings that were chosen by name, so are drawn. */
  readonly fittings?: ReadonlySet<string>;
  /** The files that count as not read, each with why. What one did hold may be drawn all the same. */
  readonly unread: readonly (readonly [file: string, why: string, isDrawn?: boolean])[];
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

/** The subscription and resource group in an id. */
export const PLACE = /^\/subscriptions\/([^/]+)(?:\/resourcegroups\/([^/]+))?/;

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

/** Results that stopped before the last one. `script` fetches what is left, and nothing else. */
export class MoreAzureResults extends ImportError {
  readonly script: string;
  constructor(files: readonly string[], script: string) {
    super(`There is more to fetch after ${files.join(", ")}, so nothing was drawn.`);
    this.script = script;
  }
}

interface Planned {
  readonly file: string;
  readonly isNeededOnly: boolean;
  readonly isNamed: boolean;
  /** Its entry in `plan.json`, if that is where it came from. */
  readonly asked?: Row;
}

/**
 * What the commands were written with, from the plan; nothing if it can't be relied on. The values are checked
 * again where the commands are made.
 */
const optionsOf = (plan: Row): AzureCommandOptions | undefined => {
  const lists = [plan.types, plan.resourceGroups, plan.subscriptions].map((value) => value ?? []);
  if (!lists.every((list) => Array.isArray(list) && list.every((one) => typeof one === "string"))) return undefined;
  const [types, resourceGroups, subscriptions] = lists as string[][];
  return { types: types!, resourceGroups: resourceGroups!, subscriptions: subscriptions! };
};

/** What `plan.json` says was asked for, or else what the commands ask for when nothing narrows them. */
const planned = async (
  folder: string,
): Promise<{
  readonly files: readonly Planned[];
  readonly isNarrowed: boolean;
  readonly types: readonly string[];
  readonly written: string;
  readonly options: AzureCommandOptions | undefined;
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
    written: asText(json.written) ?? "",
    options: optionsOf(json),
  };
};

/** One page of results, or why it isn't one. */
const pageAt = async (
  path: string,
  isAccounts: boolean,
): Promise<
  { readonly data: unknown[]; readonly token: unknown; readonly total: unknown } | { readonly why: string }
> => {
  const result = await parsed(path);
  if ("why" in result) return result;
  // `az account list` prints an array; `az graph query` an object with the rows in `data`.
  const { data, skip_token: token, total_records: total } = asRow(result.json);
  const rows = isAccounts ? result.json : data;
  return Array.isArray(rows) ? { data: rows, token, total } : { why: "doesn't hold results" };
};

/** With `partial`, draws what there is rather than asking for the rest. */
export const readResults = async (folder: string, partial = false): Promise<Results> => {
  const isFolder = await stat(folder).then(
    (one) => one.isDirectory(),
    () => false,
  );
  if (!isFolder) throw new ImportError(`There is no folder at ${folder}.`);
  let subscriptions: Row[] = [];
  const groups: Row[] = [];
  const assignments: Row[] = [];
  const roles: Row[] = [];
  const publicIps: Row[] = [];
  const rows: ({ row: Row; isElsewhere: boolean } & Asked)[] = [];
  const unread: (readonly [string, string, boolean?])[] = [];
  const left: NextPage[] = [];
  const finished: Row[] = [];
  let read = 0;
  const { files, isNarrowed, types, written, options } = await planned(folder);
  const hasPlan = files.some((one) => one.asked);
  for (const { file, isNeededOnly, isNamed, asked } of files) {
    const data: unknown[] = [];
    let at = file;
    let next: NextPage | undefined;
    let total: unknown;
    let why: string | undefined;
    // The page `why` is about was read, and its rows kept.
    let isDrawn = false;
    // A page that is missing ends this, at the latest.
    for (let number = 1; ; number++) {
      const page = await pageAt(join(folder, at), file === "subscriptions.json");
      if ("why" in page) {
        why = page.why;
        break;
      }
      for (const row of page.data) data.push(row);
      total = page.total;
      next = undefined;
      if (page.token == null) break;
      if (!isSkipToken(page.token)) {
        if (partial) {
          why = "has more, but no skip token to fetch it with";
          isDrawn = data.length > 0;
        } else
          throw new ImportError(
            `${at} says there is more, but its skip token isn't one Azure would give. Write the commands again with --commands and --force, or draw what there is with --partial.`,
          );
        break;
      }
      const into = pageFile(file, number + 1, written, page.token);
      next = { first: file, after: at, number: number + 1, token: page.token, into };
      at = into;
    }
    if (next) left.push(next);
    // Azure can cut a result short and give no token for the rest.
    else if (!why && typeof total === "number" && total > data.length) {
      why = "doesn't hold every result";
      isDrawn = data.length > 0;
      at = file;
    }
    if (why) unread.push([at, why, isDrawn]);
    // The first page is all there is to go on.
    if (why && at === file && !isDrawn) continue;
    read++;
    if (asked && !why) finished.push(asked);
    const found = asRows(data);
    if (file === "subscriptions.json") subscriptions = found;
    else if (file === "resource-groups.json") for (const row of found) groups.push(row);
    else if (file === "role-assignments.json") for (const row of found) assignments.push(row);
    else if (file === "role-names.json") for (const row of found) roles.push(row);
    else if (file === "public-ip-addresses.json") for (const row of found) publicIps.push(row);
    else {
      // Asked for from the resource groups that weren't chosen.
      const isElsewhere = asked?.notResourceGroups !== undefined;
      for (const row of found) rows.push({ row, isNeededOnly, isNamed, isElsewhere });
    }
  }
  if (!read)
    throw new ImportError(
      `There are no results in ${folder}. Run sh ${join(folder, "commands.sh")} where az is logged in, then import the folder.`,
    );
  if (left.length && !partial) {
    if (!hasPlan || !options)
      throw new ImportError(
        "There is more to fetch, but plan.json doesn't say what was asked for. Write the commands again with --commands, or draw what there is with --partial.",
      );
    throw new MoreAzureResults(
      left.map((one) => one.after),
      nextPageScript(options, left),
    );
  }
  const isWhole = !isNarrowed && finished.length === files.length;
  return { subscriptions, groups, assignments, roles, publicIps, rows, types, unread, finished, isWhole, hasPlan };
};
