interface TerraformOptions {
    /** Import only these roots, given as paths from the folder being imported. */
    readonly roots?: readonly string[];
    readonly varFiles?: readonly string[];
    readonly vars?: Readonly<Record<string, string>>;
    /** Draw the plumbing too. */
    readonly all?: boolean;
    /** Draw permission, security group and private DNS Links too. As `all` unless given. */
    readonly allLinks?: boolean;
}
