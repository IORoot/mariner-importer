/** The import type that draws what is running in Azure, from the results of the commands. */
import type { Infrastructure } from "../infrastructure.ts";
import { type AzureOptions, chooseFrom } from "./choose.ts";
import { drawAzure } from "./draw.ts";
import { readResults } from "./read.ts";
import { readingOf } from "./reading.ts";

export type { AzureOptions };

export const readAzure = async (folder: string, options: AzureOptions = {}): Promise<Infrastructure> => {
  const results = await readResults(folder, options.partial);
  const chosen = await chooseFrom(results, options);
  const drawn = drawAzure(chosen.results, options);
  const noPlan = "plan.json doesn't say what was asked for, so an update removes nothing.";
  const warnings = [...drawn.notes.warnings, ...(results.hasPlan ? [] : [noPlan])];
  // Read from everything, so that choosing fewer parts is never taken for their being gone.
  const reading = readingOf(results);
  const isWhole = reading.isWhole && !chosen.isNarrowed;
  return { ...drawn, notes: { ...drawn.notes, warnings }, reading: { ...reading, isWhole } };
};
