/**
 * Asks Mariner whether it can read a Source, without waiting for it to route every Link, which takes it
 * the best part of a minute when there are hundreds.
 */
import { parse, ParseError } from "mariner-js";
import { readLine } from "./lines.ts";

/** A line Mariner always refuses, so that it stops there: before it lays anything out. */
const STOP = "?";

/** The same Source with its Links blanked, to keep line numbers: what Mariner reads quickly however many there are. */
export const withoutLinks = (lines: readonly string[]): string =>
  lines.map((line) => (readLine(line).kind === "link" ? "" : line)).join("\n");

export const checkSource = async (source: string): Promise<void> => {
  const lines = source.trimEnd().split("\n");
  const read = lines.map(readLine);

  // Every statement by itself, Links included. The first mistake is the one reported.
  const refusal: unknown = await parse([...lines, STOP].join("\n")).catch((error: unknown) => error);
  const isStop = refusal instanceof ParseError && refusal.line === lines.length + 1;
  if (!isStop) throw refusal instanceof Error ? refusal : new Error("Mariner read something it should have refused.");

  // What only the whole shows: braces, placements and what stands on what.
  await parse(withoutLinks(lines));

  const ids = new Set(read.flatMap((line) => (line.kind === "node" ? line.id : [])));
  read.forEach((line, at) => {
    if (line.kind !== "link") return;
    for (const end of [line.from, line.to])
      if (end !== undefined && /^[A-Za-z_]/.test(end) && !ids.has(end))
        throw new Error(`${at + 1}: Unknown link target "${end}"`);
  });
};
