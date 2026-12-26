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
  /** The key of the Node it belongs to, and is drawn beside. */
  readonly partOf?: string;
  /** The key of the Node this one says something about, and stands level with: what a rule names. */
  readonly about?: string;
  /** Stand it to the right of the node with this key, to begin with. */
  readonly rightOf?: string;
}

export type LinkOperator = "-->" | "---" | "<-->";

/**
 * What a Link says, where that changes how it looks and runs. `part` joins a Node to what is `partOf` it, either way
 * round. `guards` joins what guards to what it guards. `allows` and `denies` join a rule to what it is `about`, the
 * arrow pointing the way the traffic goes.
 */
export type LinkMeaning = "part" | "guards" | "certificate" | "allows" | "denies";

export interface ImportedLink {
  readonly key: string;
  readonly from: string;
  readonly to: string;
  readonly operator: LinkOperator;
  readonly label?: string;
  readonly meaning?: LinkMeaning;
}

/** A Link's key, whichever way round it goes. */
export const linkKey = (ends: readonly string[]): string => [...ends].sort().join(" & ");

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
  /** Left out for `network`. The record remembers it, and a change of it moves what is already there. */
  readonly groupBy?: "resource-group";
  /** From an import that can't be sure it read everything. The others leave it out. */
  readonly reading?: Reading;
}

/**
 * What can be told about things that aren't among the Nodes and Links. With one of these, an update takes out only
 * what has gone, and moves nothing unless its Platform has.
 */
export interface Reading {
  /** What has become of the Node with this key: still there though not drawn, not read, or gone. */
  readonly fate: (key: string) => "there" | "unread" | "gone";
  /** The keys of the Links that are still there, drawn or not. */
  readonly links: ReadonlySet<string>;
  /** Everything that could give a Link was read. Without that, no Link is taken out or changed. */
  readonly isWhole: boolean;
  /** Nodes whose names weren't read, so whose labels are stand-ins. */
  readonly unnamed: ReadonlySet<string>;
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
