interface ImportRecord {
    readonly version: 1;
    readonly about: string;
    /** What made the diagram. Records from before there was a choice don't say: it was Terraform. */
    readonly importType?: ImportType;
    readonly nodes: Readonly<Record<string, RecordedNode>>;
    readonly links: Readonly<Record<string, RecordedLink>>;
}
