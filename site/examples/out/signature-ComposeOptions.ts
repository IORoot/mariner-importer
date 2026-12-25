interface ComposeOptions {
    /** Import only these projects, given as folders from the one being imported. */
    readonly roots?: readonly string[];
    /** Use these files, given from the folder, in place of those with standard names. */
    readonly files?: readonly string[];
    /** Include the services behind these profiles. */
    readonly profiles?: readonly string[];
    /** Draw folders mounted from the machine too. */
    readonly all?: boolean;
    readonly allLinks?: boolean;
}
