/** What every import type produces. It knows nothing of any one of them, or of how Mariner's text is written. */

/** A thing to draw. */
export interface ImportedNode {
  /**
   * What it is called in the imported code. It must stay the same from one import to the next. The same thing on
   * several Platforms has ` @ ` and the Platform's key after it on each.
   */
  readonly key: string;
  /** The Mariner Entity type. */
  readonly type: string;
  readonly label: string;
  /** What to make its id from, before it is made valid and unique. */
  readonly idHint: string;
  /** The key of the Platform it stands on. */
  readonly parent?: string;
  /** Slug of the Simple Icons icon on its top. */
  readonly icon?: string;
  /** Stand it to the right of the node with this key, to begin with. */
  readonly rightOf?: string;
}

export type LinkOperator = "-->" | "---" | "<-->";

export interface ImportedLink {
  readonly key: string;
  readonly from: string;
  readonly to: string;
  readonly operator: LinkOperator;
  readonly label?: string;
}

export type ImportType = "terraform" | "compose" | "kubernetes" | "azure";

export interface Infrastructure {
  /** An update must be of the same type as made the diagram. */
  readonly importType: ImportType;
  /** Every Platform comes before what stands on it. */
  readonly nodes: readonly ImportedNode[];
  readonly links: readonly ImportedLink[];
  /** Old key to new, for what the code says has been renamed. The first that gives a key in `nodes` is used. */
  readonly moved: ReadonlyMap<string, string> | readonly (readonly [from: string, to: string])[];
  readonly notes: Notes;
}

/** What the person importing should know. */
export interface Notes {
  readonly warnings: readonly string[];
  /** How many of each kind were not drawn. */
  readonly leftOut: ReadonlyMap<string, number>;
  /** How many of each kind were drawn as plain shapes, as Mariner has no type for them. */
  readonly plain: ReadonlyMap<string, number>;
  /** What the summary ends with. */
  readonly footnote?: string;
}

/** Something the person importing has to put right. Its message is all they need to see. */
export class ImportError extends Error {
  override readonly name = "ImportError";
}
