interface Notes {
    readonly warnings: readonly string[];
    /** How many of each kind were not drawn. */
    readonly leftOut: ReadonlyMap<string, number>;
    /** How many of each kind were drawn as plain shapes, as Mariner has no type for them. */
    readonly plain: ReadonlyMap<string, number>;
    /** What the summary ends with. */
    readonly footnote?: string;
}
