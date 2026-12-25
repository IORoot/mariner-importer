interface Infrastructure {
    /** An update must be of the same type as made the diagram. */
    readonly importType: ImportType;
    /** Every Platform comes before what stands on it. */
    readonly nodes: readonly ImportedNode[];
    readonly links: readonly ImportedLink[];
    /** Old key to new, for what the code says has been renamed. */
    readonly moved: ReadonlyMap<string, string>;
    readonly notes: Notes;
}
