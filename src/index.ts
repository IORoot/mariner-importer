/** Turns infrastructure code into Mariner diagrams, and keeps them up to date. */
import { type AzureOptions, readAzure } from "./azure/index.ts";
import { type ComposeOptions, readCompose } from "./compose/index.ts";
import { arrange, listedOnce } from "./diagram/arrange.ts";
import { checkSource } from "./diagram/check.ts";
import { type Diagram, writeDiagram, type WrittenDiagram } from "./diagram/diagram.ts";
import { holdPlaces } from "./diagram/grid.ts";
import { ImportError, type Infrastructure, type Notes } from "./infrastructure.ts";
import { type KubernetesOptions, readKubernetes } from "./kubernetes/index.ts";
import { readTerraform, type TerraformOptions } from "./terraform/index.ts";

export { type AzureCommandOptions, azureCommands } from "./azure/commands.ts";
export { type AzureOptions, readAzure } from "./azure/index.ts";
export { MoreAzureResults } from "./azure/read.ts";
export { type ComposeOptions, readCompose } from "./compose/index.ts";
export type { Changes, Diagram, WrittenDiagram } from "./diagram/diagram.ts";
export { type ImportRecord, readRecord, writeRecord } from "./diagram/record.ts";
export {
  type ImportedLink,
  type ImportedNode,
  ImportError,
  type ImportType,
  type Infrastructure,
  type LinkMeaning,
  type LinkOperator,
  type Notes,
  type Reading,
} from "./infrastructure.ts";
export { type KubernetesOptions, readKubernetes } from "./kubernetes/index.ts";
export { readTerraform, type TerraformOptions } from "./terraform/index.ts";

export interface Imported extends WrittenDiagram {
  readonly notes: Notes;
}

/** Writes any import type's infrastructure as a diagram, or into `existing`. Mariner has parsed what it gives. */
export const importInfrastructure = async (infrastructure: Infrastructure, existing?: Diagram): Promise<Imported> => {
  const { importType } = infrastructure;
  const made = existing?.record.importType ?? "terraform";
  if (existing && made !== importType)
    throw new ImportError(
      `The diagram was made from ${made}, so ${importType} would replace all of it. Use another file.`,
    );
  // Only Azure has rules that name several things.
  const drawn = importType === "azure" ? listedOnce(infrastructure, existing?.record) : infrastructure;
  let written = writeDiagram(drawn, existing);
  try {
    // Azure only, until it has proved itself. A diagram is arranged once; after that nothing in it is moved.
    if (importType === "azure") {
      if (!existing) written = await arrange(written, drawn);
      // A change of grouping takes things from beside others in an old grid, as removing them does.
      else if (written.changes.removed.length || existing.record.groupBy !== infrastructure.groupBy)
        written = { ...written, source: await holdPlaces(existing.source, written.source) };
    }
    await checkSource(written.source);
  } catch (error) {
    const why = error instanceof Error ? error.message : String(error);
    // The author's own mistake is theirs to put right; anything else is this importer's.
    if (existing) {
      const wasBroken = await checkSource(existing.source).then(
        () => undefined,
        (before: unknown) => (before instanceof Error ? before.message : String(before)),
      );
      if (wasBroken)
        throw new ImportError(`The diagram already has a mistake in it, so it wasn't updated. ${wasBroken}`);
    }
    throw new Error(`Mariner couldn't read the diagram this made, which is a fault in mariner-importer. ${why}`);
  }
  return { ...written, notes: infrastructure.notes };
};

/** Imports a folder of Terraform. */
export const importTerraform = async (
  folder: string,
  options: TerraformOptions = {},
  existing?: Diagram,
): Promise<Imported> => importInfrastructure(await readTerraform(folder, options), existing);

/** Imports a folder of Docker Compose files. */
export const importCompose = async (
  folder: string,
  options: ComposeOptions = {},
  existing?: Diagram,
): Promise<Imported> => importInfrastructure(await readCompose(folder, options), existing);

/** Imports a folder of Kubernetes manifests, Helm charts or Kustomize overlays. */
export const importKubernetes = async (
  folder: string,
  options: KubernetesOptions = {},
  existing?: Diagram,
): Promise<Imported> => importInfrastructure(await readKubernetes(folder, options), existing);

/** Imports a folder of results from the Azure commands. */
export const importAzure = async (folder: string, options: AzureOptions = {}, existing?: Diagram): Promise<Imported> =>
  importInfrastructure(
    // Without the option, as the diagram was last grouped.
    await readAzure(folder, {
      ...options,
      ...(!options.groupBy && existing?.record.groupBy && { groupBy: existing.record.groupBy }),
    }),
    existing,
  );
