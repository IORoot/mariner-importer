/** The Kubernetes import type: manifests, Helm charts and Kustomize overlays. */
import { ContainerDrawing, Roots } from "../containers/drawing.ts";
import { lookOf } from "../containers/images.ts";
import type { Infrastructure } from "../infrastructure.ts";
import {
  claimsOf,
  Cluster,
  gatewayHosts,
  imageOf,
  isClusterWide,
  isGateway,
  isLoadBalancer,
  isWorkload,
  type Resource,
  routeOf,
  scaledBy,
  settingsOf,
} from "./cluster.ts";
import { readRoots, type Root } from "./roots.ts";

export interface KubernetesOptions {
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

/** `ServiceAccount` as "Service account". */
const asWords = (kind: string) => {
  const words = kind.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
};

const asLabel = (hosts: readonly string[], name: string) => {
  const [first, ...others] = new Set(hosts);
  return first && !others.length ? first : name;
};

const drawRoot = (drawing: ContainerDrawing, roots: Roots, root: Root, namespace: string, all: boolean) => {
  const { key, zone } = roots.start(root.name);
  const cluster = new Cluster(root.resources, namespace);
  const platform = drawing.node({
    key: key("cluster"),
    type: "cluster",
    label: "Kubernetes cluster",
    idHint: "cluster",
    ...zone,
  });
  const namespaceAt = (name: string) =>
    drawing.node({
      key: key(`Namespace/${name}`),
      type: "zone",
      label: name,
      idHint: `namespace-${name}`,
      parent: platform,
    });
  const keyOf = ({ kind, namespace: at, name }: Resource) => key(`${kind}/${at}/${name}`);
  const { resources } = cluster;
  const workloads = resources.filter(isWorkload);

  for (const one of workloads) {
    const replicas = cluster.replicas(one);
    drawing.node({
      key: keyOf(one),
      ...lookOf(imageOf(one)),
      label: `${one.name}${replicas ? ` ×${replicas}` : ""}`,
      idHint: one.name,
      parent: namespaceAt(one.namespace),
    });
  }

  const wayIn = (one: Resource, hosts: readonly string[]) => {
    const node = drawing.node({
      key: keyOf(one),
      type: "load-balancer",
      label: asLabel(hosts, one.name),
      idHint: `${one.kind}-${one.name}`,
      parent: namespaceAt(one.namespace),
    });
    drawing.reached(node);
    return node;
  };
  const gateways = resources.filter(isGateway);
  for (const one of gateways) wayIn(one, gatewayHosts(one));
  const routes = new Set<Resource>();
  for (const one of resources) {
    const route = routeOf(cluster, one);
    if (!route) continue;
    routes.add(one);
    if (route.isInside || !route.backends.length) continue;
    const through = route.gateways.flatMap(
      ({ name, namespace: at }) => gateways.find((gateway) => gateway.name === name && gateway.namespace === at) ?? [],
    );
    for (const from of through.length ? through.map(keyOf) : [wayIn(one, route.hosts)])
      for (const { label, workloads: behind } of route.backends)
        for (const workload of behind) drawing.link(from, keyOf(workload), "uses", label);
  }
  for (const one of resources.filter(isLoadBalancer)) {
    const backend = cluster.backend(one.name, one.namespace);
    for (const workload of backend?.workloads ?? []) drawing.reached(keyOf(workload), backend!.label);
  }

  for (const one of workloads) {
    for (const [host, minor] of cluster.hostsOf(one)) {
      const service = cluster.serviceAt(host, one.namespace);
      for (const other of service ? cluster.behind(service) : [])
        drawing.link(keyOf(one), keyOf(other), "uses", undefined, minor);
    }
    for (const claim of claimsOf(one)) {
      const isOwn = !cluster.find("PersistentVolumeClaim", claim, one.namespace);
      const node = drawing.node({
        // A StatefulSet's claims are its own, though several may call theirs `data`.
        key: key(
          `PersistentVolumeClaim/${one.namespace}/${isOwn && one.kind === "StatefulSet" ? `${one.name}/` : ""}${claim}`,
        ),
        type: "nas",
        label: claim,
        idHint: `volume-${one.kind === "StatefulSet" && isOwn ? `${one.name}-` : ""}${claim}`,
        parent: namespaceAt(one.namespace),
      });
      drawing.link(keyOf(one), node, "joined");
    }
  }

  const isRead = (one: Resource) =>
    isWorkload(one) ||
    isGateway(one) ||
    routes.has(one) ||
    ["Namespace", "Service"].includes(one.kind) ||
    drawing.has(keyOf(one));
  for (const one of resources) {
    if (isRead(one)) continue;
    if (!all) {
      drawing.leaveOut(one.kind);
      continue;
    }
    drawing.node({
      key: keyOf(one),
      type: "rectangle",
      label: `${one.name}\n${asWords(one.kind)}`,
      idHint: `${one.kind}-${one.name}`,
      parent: isClusterWide(one) ? platform : namespaceAt(one.namespace),
    });
    drawing.drawnPlain(one.kind);
    const scaled = scaledBy(one);
    const target = scaled && cluster.find(scaled.kind, scaled.name, one.namespace);
    if (target) drawing.link(keyOf(one), keyOf(target), "joined");
  }
  if (all) {
    for (const one of workloads)
      for (const kind of ["ConfigMap", "Secret"] as const)
        for (const name of settingsOf(one, kind)) {
          const used = cluster.find(kind, name, one.namespace);
          if (used) drawing.link(keyOf(one), keyOf(used), "joined");
        }
  }
  if (cluster.hooks) drawing.leaveOut("Helm hooks", cluster.hooks);
};

/** Reads a folder. Helm and kubectl are run to write charts and overlays out, but never against a cluster. */
export const readKubernetes = async (path: string, options: KubernetesOptions = {}): Promise<Infrastructure> => {
  const found = await readRoots(path, options);
  const drawing = new ContainerDrawing(options.allLinks ?? options.all ?? false);
  const roots = new Roots(drawing, found.length);
  for (const root of found) drawRoot(drawing, roots, root, options.namespace ?? "default", options.all ?? false);
  return drawing.finish("kubernetes");
};
