interface AzureCommandOptions {
    /** Short names such as `vm`, or Azure's such as `microsoft.compute/virtualmachines`. Everything, if empty. */
    readonly types?: readonly string[];
    readonly resourceGroups?: readonly string[];
    /** Ids. */
    readonly subscriptions?: readonly string[];
}
