/** What the importer remembers of what it last wrote, so that it can tell its own work from the author's. */
import { ImportError, type ImportType, type LinkMeaning, type LinkOperator } from "../infrastructure.ts";

export interface RecordedNode {
  readonly id: string;
  readonly type: string;
  readonly label: string;
  readonly parent?: string;
  readonly icon?: string;
  /** Where the importer put it, as `x,y`: an `at` that says otherwise is the author's. */
  readonly at?: string;
  /** The author took it out, so it stays out. */
  readonly deleted?: true;
}

export interface RecordedLink {
  readonly id: string;
  readonly operator: LinkOperator;
  readonly label?: string;
  /** Kept so that a change of it can be told from the author's colour. */
  readonly meaning?: LinkMeaning;
  readonly deleted?: true;
}

export interface ImportRecord {
  readonly version: 1;
  readonly about: string;
  /** What made the diagram. Records from before there was a choice don't say: it was Terraform. */
  readonly importType?: ImportType;
  /** Only where it isn't `network`. */
  readonly groupBy?: "resource-group";
  readonly nodes: Readonly<Record<string, RecordedNode>>;
  readonly links: Readonly<Record<string, RecordedLink>>;
}

export const emptyRecord = (): ImportRecord => ({
  version: 1,
  about: "Written by mariner-importer. Keep it beside the diagram: it is how your changes survive the next import.",
  nodes: {},
  links: {},
});

export const readRecord = (text: string, path: string): ImportRecord => {
  let record: Partial<ImportRecord> | null = null;
  try {
    record = JSON.parse(text) as Partial<ImportRecord> | null;
  } catch {
    // Reported below.
  }
  if (!record || typeof record.nodes !== "object" || typeof record.links !== "object")
    throw new ImportError(
      `${path} can't be read as an import record. Restore it, or use --force to start the diagram again.`,
    );
  if (record.version !== 1) throw new ImportError(`${path} was written by a newer version of mariner-importer.`);
  return record as ImportRecord;
};

export const writeRecord = (record: ImportRecord): string => `${JSON.stringify(record, null, 2)}\n`;
