interface Reading {
    /** What has become of the Node with this key: still there though not drawn, not read, or gone. */
    readonly fate: (key: string) => "there" | "unread" | "gone";
    /** The keys of the Links that are still there, drawn or not. */
    readonly links: ReadonlySet<string>;
    /** Everything that could give a Link was read. Without that, no Link is taken out or changed. */
    readonly isWhole: boolean;
    /** Nodes whose names weren't read, so whose labels are stand-ins. */
    readonly unnamed: ReadonlySet<string>;
}
