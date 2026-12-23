interface KubernetesOptions {
    /** Import only these charts, overlays or folders of manifests, given from the folder being imported. */
    readonly roots?: readonly string[];
    /** Helm values files. */
    readonly valueFiles?: readonly string[];
    /** Helm values, each as `name=value`. */
    readonly set?: readonly string[];
    /** Where whatever names no namespace goes. */
    readonly namespace?: string;
    /** Draw ConfigMaps, Secrets, permissions and the rest too. */
    readonly all?: boolean;
    readonly allLinks?: boolean;
}
