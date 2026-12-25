interface Changes {
    readonly added: readonly string[];
    readonly removed: readonly string[];
    readonly changed: readonly string[];
    /** Left out because the author deleted them. */
    readonly kept: readonly string[];
}
