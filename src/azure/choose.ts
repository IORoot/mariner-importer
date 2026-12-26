/**
 * Which of the results to draw. Nothing is taken out of them: what isn't chosen is only marked, so that it can still
 * place what is, and so that an update knows it is there.
 */
import { ImportError } from "../infrastructure.ts";
import { choose } from "./commands.ts";
import type { DrawOptions } from "./draw.ts";
import { KINDS } from "./kinds.ts";
import { asText, type Results, type Row } from "./read.ts";
import { kindOfArm } from "./types.ts";

/** A type or resource group that can be left out, and how many things it has. */
export interface Choice {
  readonly of: "type" | "resource-group";
  readonly name: string;
  readonly count: number;
}

export interface AzureOptions extends DrawOptions {
  /** Only these types, such as `vm` or `microsoft.compute/virtualmachines`. */
  readonly types?: readonly string[];
  /** Only these, by name. */
  readonly resourceGroups?: readonly string[];
  /** Only these, by id. */
  readonly subscriptions?: readonly string[];
  /** Draw results that stopped before the last one, rather than throwing `MoreAzureResults`. */
  readonly partial?: boolean;
  /** Asked what to leave out, when none of the three above is given. */
  readonly pick?: (choices: readonly Choice[]) => Promise<readonly Choice[]>;
}

const PLACE = /^\/subscriptions\/([^/]+)(?:\/resourcegroups\/([^/]+))?/;

const typeOf = (row: Row) => asText(row.type)?.toLowerCase() ?? "";
const placeOf = (row: Row) => PLACE.exec(asText(row.id)?.toLowerCase() ?? "") ?? [];
const isFitting = (type: string) => type === "microsoft.network/connections" || kindOfArm(type).is === "plumbing";

/**
 * The fittings these words name, which are therefore drawn: by Azure's name for one, or a short name that means
 * nothing else. `vpn-gateway` covers connections too, but doesn't name them.
 */
const fittingsNamed = (words: readonly string[]): ReadonlySet<string> =>
  new Set(
    words
      .map((word) => word.toLowerCase())
      .flatMap((word) =>
        word.includes("/")
          ? [word]
          : KINDS.filter((kind) => kind.names.includes(word) && kind.types.every(isFitting)).flatMap(
              (kind) => kind.types,
            ),
      ),
  );

const typesOf = (words: readonly string[]): ReadonlySet<string> => {
  const { chosen, others } = choose(words);
  return new Set([...[...chosen.values()].flatMap((types) => [...types]), ...others]);
};

const tally = (names: readonly string[]) => {
  const counts = new Map<string, number>();
  for (const name of names) counts.set(name, (counts.get(name) ?? 0) + 1);
  return [...counts].sort(([a], [b]) => a.localeCompare(b));
};

/** Each thing once, of those that would be drawn if everything were chosen. */
const drawable = (results: Results, all: boolean, named: ReadonlySet<string>): Row[] => {
  const things = new Map<string, Row>();
  for (const { row, isNeededOnly } of results.rows) {
    const id = asText(row.id)?.toLowerCase();
    const type = typeOf(row);
    if (!id || !type || (!all && (isNeededOnly || (isFitting(type) && !named.has(type))))) continue;
    things.set(id, row);
  }
  return [...things.values()];
};

const choicesIn = (things: readonly Row[]): Choice[] => [
  ...tally(things.map(typeOf)).map(([name, count]) => ({ of: "type" as const, name, count })),
  ...tally(things.flatMap((row) => placeOf(row)[2] ?? [])).map(([name, count]) => ({
    of: "resource-group" as const,
    name,
    count,
  })),
];

const said = (choices: readonly Choice[], of: Choice["of"]) =>
  choices
    .filter((one) => one.of === of)
    .map(({ name, count }) => `${name} (${count})`)
    .join(", ");

/** Stops at the first thing asked for that isn't in the results at all. */
const checkThere = (results: Results, options: AzureOptions, choices: readonly Choice[]): void => {
  const rows = results.rows.map(({ row }) => row);
  for (const word of options.types ?? []) {
    const types = typesOf([word]);
    if (types.size && !rows.some((row) => types.has(typeOf(row))))
      throw new ImportError(`Nothing in the results is of the type "${word}". There are: ${said(choices, "type")}.`);
  }
  for (const name of options.resourceGroups ?? [])
    if (!rows.some((row) => placeOf(row)[2] === name.toLowerCase()))
      throw new ImportError(
        `Nothing in the results is in the resource group "${name}". There are: ${said(choices, "resource-group")}.`,
      );
  for (const id of options.subscriptions ?? [])
    if (!rows.some((row) => placeOf(row)[1] === id.toLowerCase())) {
      const names = new Map(results.subscriptions.map((one) => [asText(one.id)?.toLowerCase(), asText(one.name)]));
      const there = tally(rows.flatMap((row) => placeOf(row)[1] ?? [])).map(
        ([sub, count]) => `${names.get(sub) ?? "unnamed"} ${sub} (${count})`,
      );
      throw new ImportError(`Nothing in the results is in the subscription "${id}". There are: ${there.join(", ")}.`);
    }
};

export const chooseFrom = async (
  results: Results,
  options: AzureOptions,
): Promise<{ readonly results: Results; readonly isNarrowed: boolean }> => {
  const { all = false, types = [], resourceGroups = [], subscriptions = [], pick } = options;
  const lower = (values: readonly string[]) => new Set(values.map((value) => value.toLowerCase()));
  const fittings = fittingsNamed([...results.types, ...types]);
  const wanted = types.length ? typesOf(types) : undefined;
  const groups = resourceGroups.length ? lower(resourceGroups) : undefined;
  const subs = subscriptions.length ? lower(subscriptions) : undefined;

  const choices = choicesIn(drawable(results, all, fittings));
  checkThere(results, options, choices);
  const isGiven = Boolean(wanted || groups || subs);
  const unticked = isGiven || !pick ? [] : await pick(choices);
  const left = (of: Choice["of"]) => new Set(unticked.filter((one) => one.of === of).map((one) => one.name));
  const [notTypes, notGroups] = [left("type"), left("resource-group")];

  const rows = results.rows.map((one) => {
    const type = typeOf(one.row);
    const [, sub, group] = placeOf(one.row);
    const isChosen =
      (!wanted || wanted.has(type)) &&
      !notTypes.has(type) &&
      (!groups || groups.has(group ?? "")) &&
      !notGroups.has(group ?? "") &&
      (!subs || subs.has(sub ?? ""));
    if (!isChosen) return { ...one, isNamed: false, isUnchosen: true };
    // Asked for by name, so no longer only there to place something else.
    return wanted ? { ...one, isNeededOnly: false, isNamed: true } : one;
  });

  const chosen = { ...results, rows: rows.filter((one) => !("isUnchosen" in one)) };
  if (isGiven && !drawable(chosen, all, fittings).length)
    throw new ImportError(
      `Nothing in the results matches all of those together. The types are: ${said(choices, "type")}. The resource groups are: ${said(choices, "resource-group")}.`,
    );
  const listed = subs
    ? results.subscriptions.filter((one) => subs.has(asText(one.id)?.toLowerCase() ?? ""))
    : results.subscriptions;
  return {
    results: { ...results, rows, subscriptions: listed, fittings },
    isNarrowed: chosen.rows.length < rows.length || listed.length < results.subscriptions.length,
  };
};
