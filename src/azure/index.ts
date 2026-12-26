/** The import type that draws what is running in Azure, from the results of the commands. */
import type { Infrastructure } from "../infrastructure.ts";
import { type DrawOptions, drawAzure } from "./draw.ts";
import { readResults } from "./read.ts";

export type AzureOptions = DrawOptions;

export const readAzure = async (folder: string, options: AzureOptions = {}): Promise<Infrastructure> =>
  drawAzure(await readResults(folder), options);
