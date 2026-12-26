interface AzureOptions extends DrawOptions {
    /** Only these types, such as `vm` or `microsoft.compute/virtualmachines`. */
    readonly types?: readonly string[];
    /** Only these, by name. */
    readonly resourceGroups?: readonly string[];
    /** Only these, by id. */
    readonly subscriptions?: readonly string[];
    /** Draw results that stopped before the last one, rather than throwing `MoreAzureResults`. */
    readonly partial?: boolean;
    /** Asked what to leave out, when none of the three above is given. */
    readonly pick?: (choices: readonly Choice[]) => Promise<readonly Choice[]>;
}
