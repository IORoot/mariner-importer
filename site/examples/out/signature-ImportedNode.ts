interface ImportedNode {
    /**
     * What it is called in the imported code. It must stay the same from one import to the next. The same thing on
     * several Platforms has ` @ ` and the Platform's key after it on each.
     */
    readonly key: string;
    /** The Mariner Entity type. */
    readonly type: string;
    readonly label: string;
    /** What to make its id from, before it is made valid and unique. */
    readonly idHint: string;
    /** The key of the Platform it stands on. */
    readonly parent?: string;
    /** Slug of the Simple Icons icon on its top. */
    readonly icon?: string;
    /** The key of the Node it belongs to, and is drawn beside. */
    readonly partOf?: string;
    /** The key of the Node this one says something about, and stands level with: what a rule names. */
    readonly about?: string;
    /** Stand it to the right of the node with this key, to begin with. */
    readonly rightOf?: string;
}
