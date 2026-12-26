interface ImportedLink {
    readonly key: string;
    readonly from: string;
    readonly to: string;
    readonly operator: LinkOperator;
    readonly label?: string;
    readonly meaning?: LinkMeaning;
}
