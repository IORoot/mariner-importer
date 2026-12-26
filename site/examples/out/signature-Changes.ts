interface Changes {
    readonly added: readonly string[];
    readonly removed: readonly string[];
    readonly changed: readonly string[];
    /** Left out because the author deleted them. */
    readonly kept: readonly string[];
    /** Kept as they were, as the import didn't read them. */
    readonly unread: readonly string[];
}
