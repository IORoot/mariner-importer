/** Turns infrastructure code into Mariner diagrams, and keeps them up to date. */
import { checkSource } from "./diagram/check.ts";
import { type Diagram, writeDiagram, type WrittenDiagram } from "./diagram/diagram.ts";
import type { Infrastructure, Notes } from "./infrastructure.ts";
import { readTerraform, type TerraformOptions } from "./terraform/index.ts";

export type { Changes, Diagram, WrittenDiagram } from "./diagram/diagram.ts";
export { type ImportRecord, readRecord, writeRecord } from "./diagram/record.ts";
export {
  type ImportedLink,
  type ImportedNode,
  ImportError,
  type Infrastructure,
  type LinkOperator,
  type Notes,
} from "./infrastructure.ts";
export { readTerraform, type TerraformOptions } from "./terraform/index.ts";

export interface Imported extends WrittenDiagram {
  readonly notes: Notes;
}

/** Writes any import type's infrastructure as a diagram, or into `existing`. Mariner has parsed what it gives. */
export const importInfrastructure = async (infrastructure: Infrastructure, existing?: Diagram): Promise<Imported> => {
  const written = writeDiagram(infrastructure, existing);
  try {
    await checkSource(written.source);
  } catch (error) {
    const why = error instanceof Error ? error.message : String(error);
    // The author's own mistake is theirs to put right; anything else is this importer's.
    if (existing) {
      const wasBroken = await checkSource(existing.source).then(
        () => undefined,
        (before: unknown) => (before instanceof Error ? before.message : String(before)),
      );
      if (wasBroken) throw new Error(`The diagram already has a mistake in it, so it wasn't updated. ${wasBroken}`);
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
