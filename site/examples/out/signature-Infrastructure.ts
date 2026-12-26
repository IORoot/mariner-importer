interface Infrastructure {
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
