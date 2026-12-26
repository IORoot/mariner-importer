/** The import type that draws what is running in Azure, from the results of the commands. */
import type { Infrastructure } from "../infrastructure.ts";
import { type DrawOptions, drawAzure } from "./draw.ts";
import { readResults } from "./read.ts";
import { readingOf } from "./reading.ts";

export type AzureOptions = DrawOptions;

export const readAzure = async (folder: string, options: AzureOptions = {}): Promise<Infrastructure> => {
  const results = await readResults(folder);
  const drawn = drawAzure(results, options);
  const noPlan = "plan.json doesn't say what was asked for, so an update removes nothing.";
  const warnings = [...drawn.notes.warnings, ...(results.hasPlan ? [] : [noPlan])];
  return { ...drawn, notes: { ...drawn.notes, warnings }, reading: readingOf(results) };
};
