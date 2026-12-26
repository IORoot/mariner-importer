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
  /** Each row of the other files, and how it was asked for: only to place or join something else, or by name. */
  readonly rows: readonly ({ readonly row: Row } & Asked)[];
  /** The files that count as not read, each with why. */
  readonly unread: readonly (readonly [file: string, why: string])[];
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

/** What `plan.json` says was asked for, or else what the commands ask for when nothing narrows them. */
const planned = async (folder: string): Promise<readonly ({ file: string } & Asked)[]> => {
  const plan = await parsed(join(folder, "plan.json"));
  const results = "json" in plan ? asRows(asRow(plan.json).results) : [];
  // Only our own file names, whatever the plan says.
  const asked = results.flatMap((result) => {
    const file = asText(result.file);
    return file && RESULT_FILES.includes(file)
      ? [
          {
            file,
            isNeededOnly: result.neededOnly === true,
            isNamed: result.named === true,
          },
        ]
      : [];
  });
  return asked.length
    ? asked
    : azureCommands().files.map((file) => ({
        file,
        isNeededOnly: false,
        isNamed: false,
      }));
};

export const readResults = async (folder: string): Promise<Results> => {
  const isFolder = await stat(folder).then(
    (one) => one.isDirectory(),
    () => false,
  );
  if (!isFolder) throw new ImportError(`There is no folder at ${folder}.`);
  let subscriptions: Row[] = [];
  let groups: Row[] = [];
  const rows: ({ row: Row } & Asked)[] = [];
  const unread: (readonly [string, string])[] = [];
  const unfinished: string[] = [];
  let read = 0;
  for (const { file, ...asked } of await planned(folder)) {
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
    read++;
    if (asRow(result.json).skip_token != null) unfinished.push(file);
    if (isAccounts) subscriptions = asRows(data);
    else if (file === "resource-groups.json") groups = asRows(data);
    else for (const row of asRows(data)) rows.push({ row, ...asked });
  }
  if (!read)
    throw new ImportError(
      `There are no results in ${folder}. Run sh ${join(folder, "commands.sh")} where az is logged in, then import the folder.`,
    );
  if (unfinished.length)
    throw new ImportError(
      `${unfinished.join(", ")} stopped before the last result, and fetching the rest isn't built yet. Ask for less, with --commands and --types or --resource-group, and run the commands again.`,
    );
  return { subscriptions, groups, rows, unread };
};
