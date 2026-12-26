/**
 * What an update may take out of a diagram. Not read is never the same as gone: a thing has gone only if a
 * command that finished would have returned it, and didn't.
 */
import type { Reading } from "../infrastructure.ts";
import { drawAzure } from "./draw.ts";
import { asText, PLACE, type Results, type Row } from "./read.ts";

/** Azure's name for the type of the thing with this id; nothing for a resource group. */
const typeOf = (key: string): string | undefined => {
  const at = key.lastIndexOf("/providers/");
  if (at < 0) return undefined;
  const [provider, ...rest] = key.slice(at + "/providers/".length).split("/");
  const type = [provider, ...rest.filter((_, at) => at % 2 === 0)].join("/");
  // A subnet comes with its network, and a rule with its group or policy.
  return type.replace(/^(microsoft\.network\/[a-z]+)\/(subnets|securityrules|customrules|managedrulesets)$/, "$1");
};

/** One of `plan.json`'s lists in lower case; `null` if it is something else, so can't be relied on. */
const list = (value: unknown): readonly string[] | undefined | null => {
  if (value === undefined) return undefined;
  return Array.isArray(value) && value.every((one) => typeof one === "string")
    ? value.map((one: string) => one.toLowerCase())
    : null;
};

/** Whether this command, which finished, asked for a thing of this type in this resource group. */
const asks = (asked: Row, type: string | undefined, group: string | undefined): boolean => {
  const [types, except, groups, notGroups] = [
    list(asked.types),
    list(asked.exceptTypes),
    list(asked.resourceGroups),
    list(asked.notResourceGroups),
  ];
  if (types === null || except === null || groups === null || notGroups === null) return false;
  const isType =
    type === undefined ? asked.kind === "resource-groups" : (types?.includes(type) ?? except?.includes(type) === false);
  if (!isType) return false;
  if (groups && !(group && groups.includes(group))) return false;
  return !(notGroups && (!group || notGroups.includes(group)));
};

export const readingOf = (results: Results): Reading => {
  const { subscriptions, groups, rows, finished, isWhole } = results;
  // Everything there is in the results, whether or not this import draws it.
  const everything = { all: true, allLinks: true, everyEnd: true };
  const whole = { ...results, rows: rows.map(({ row }) => ({ row, isNeededOnly: false, isNamed: false })) };
  const full = drawAzure(whole, everything);
  // The Links that stand for where things are, too: they are still so however the diagram is grouped.
  const grouped = drawAzure(whole, { ...everything, groupBy: "resource-group" });
  const ids = [...groups, ...rows.map(({ row }) => row)].flatMap((one) => asText(one.id)?.toLowerCase() ?? []);
  const there = new Set([...full.nodes.map((node) => node.key), ...ids]);
  // A login that can't see a subscription gets nothing back from it, and isn't told.
  const seen = new Set(ids.flatMap((id) => PLACE.exec(id)?.[1] ?? []));

  const named = new Set(
    [
      ...subscriptions.map((one) => asText(one.name) && `/subscriptions/${asText(one.id)}`),
      ...groups.map((one) => asText(one.name) && asText(one.id)),
    ].flatMap((key) => key?.toLowerCase() ?? []),
  );

  /** What results don't say the rules of, so none of its rules has gone. */
  const ruleless = new Set(
    rows.flatMap(({ row }) => ("rules" in row || "customRules" in row ? [] : (asText(row.id)?.toLowerCase() ?? []))),
  );

  // A rule that names VMs has a key for each.
  const withoutCopy = (key: string) => key.split(" @ ")[0]!;
  const drawn = new Set([...there].map(withoutCopy));

  return {
    fate: (key) => {
      const base = withoutCopy(key);
      // A rule listed once for all its VMs is there if any copy of it is.
      if (there.has(key) || (base === key && drawn.has(key))) return "there";
      // Which VMs a rule names can't be told from results that may be short.
      if (base !== key && !isWhole && drawn.has(base)) return "unread";
      const [owner, rule] = base.split(/\/(?:securityrules|customrules|managedrulesets)\//);
      if (rule !== undefined && ruleless.has(owner!)) return "unread";
      const [, sub, group] = PLACE.exec(key) ?? [];
      const type = typeOf(base);
      const isAsked = sub !== undefined && seen.has(sub) && finished.some((asked) => asks(asked, type, group));
      return isAsked ? "gone" : "unread";
    },
    links: new Set([...full.links, ...grouped.links].map((link) => link.key)),
    isWhole,
    unnamed: new Set(
      full.nodes.flatMap((node) =>
        (node.type === "azure-subscription" || node.type === "azure-resource-group") && !named.has(node.key)
          ? [node.key]
          : [],
      ),
    ),
  };
};
