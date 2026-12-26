/** The Terraform import type. */
import { resolve } from "node:path";
import type { Infrastructure } from "../infrastructure.ts";
import { drawAzure } from "./azure/draw.ts";
import { verifiedModuleType } from "./azure/types.ts";
import { type TerraformOptions, Workspace } from "./workspace.ts";

export type { TerraformOptions } from "./workspace.ts";

const OTHER_CLOUDS: Readonly<Record<string, string>> = { aws: "AWS", google: "Google Cloud" };

const withoutKeys = (address: string) => address.replace(/\[("(\\.|[^"\\])*"|\d+)\]/g, "");

/** Reads a folder of Terraform. It runs nothing and fetches nothing. */
export const readTerraform = async (path: string, options: TerraformOptions = {}): Promise<Infrastructure> => {
  const workspace = await Workspace.open(resolve(path), options, verifiedModuleType);
  const { leftOut, plain, ...drawn } = drawAzure(
    workspace,
    options.all ?? false,
    options.allLinks ?? options.all ?? false,
  );

  const warnings = [...workspace.warnings];
  for (const source of workspace.missingModules)
    warnings.push(
      `The module ${source} isn't on disk, so what it makes isn't known. \`terraform init\` would fetch it.`,
    );
  for (const [provider, cloud] of Object.entries(OTHER_CLOUDS)) {
    const some = [...leftOut]
      .filter(([type]) => type.startsWith(`${provider}_`))
      .reduce((sum, [, number]) => sum + number, 0);
    if (some) warnings.push(`${cloud} isn't supported yet, so ${some} of its resources are not drawn.`);
  }
  const moved = workspace.roots.flatMap((root) => {
    const at = (address: string) => (root.name === "." ? address : `${root.name}//${address}`);
    return root.module.moved().map(([from, to]) => [at(from), at(to)] as const);
  });
  // Objects are known by their block, so without the keys of its instances.
  const blocks = moved.map(([from, to]) => [withoutKeys(from), withoutKeys(to)] as const);
  return { importType: "terraform", ...drawn, moved: [...moved, ...blocks], notes: { warnings, leftOut, plain } };
};
