/** Turns what was read from Azure into Nodes: what is drawn, and what it stands in. */
import type { ImportedNode, Infrastructure } from "../infrastructure.ts";
import { asRow, asRows, asText, type Results, type Row } from "./read.ts";
import { type Kind, kindOfArm } from "./types.ts";

export interface DrawOptions {
  /** Draw fittings too. */
  readonly all?: boolean;
}

/** Anything else isn't a type of Azure's, and is left alone. */
const ARM_TYPE = /^[a-z0-9.-]+(\/[a-z0-9_.-]+)+$/;
const NETWORK = "microsoft.network/virtualnetworks";
const NSG = "microsoft.network/networksecuritygroups";
const ROUTE_TABLE = "microsoft.network/routetables";
const NAT_GATEWAY = "microsoft.network/natgateways";
/** What lives in a subnet but says so only among the ids it holds. Others merely allow one in. */
const PLACED_BY_IDS =
  /^microsoft\.(network\/(bastionhosts|azurefirewalls)|containerservice\/managedclusters|app\/managedenvironments|apimanagement\/service|cache\/redis|sql\/managedinstances|dbforpostgresql\/flexibleservers)$/;

/** Names go into a diagram of one statement to a line, and into a terminal. */
const clean = (text: string) => text.replace(/[\p{Cc}\u2028\u2029]+/gu, " ");

/** Azure isn't consistent about the case of ids, so a key is the id in lower case. */
const keyOf = (id: unknown): string | undefined => asText(id)?.toLowerCase();
const idOf = (reference: unknown) => keyOf(asRow(reference).id);
const properties = (row: unknown) => asRow(asRow(row).properties);
const primaryFirst = (rows: Row[]) =>
  [...rows].sort((a, b) => Number(properties(b).primary === true) - Number(properties(a).primary === true));
const subnetIn = (configurations: unknown) =>
  primaryFirst(asRows(configurations)).flatMap((one) => idOf(properties(one).subnet) ?? []);

export const drawAzure = (
  { subscriptions, groups, rows, unread }: Results,
  { all = false }: DrawOptions = {},
): Infrastructure => {
  const nodes = new Map<string, ImportedNode>();
  const leftOut = new Map<string, number>();
  const plainly = new Map<string, number>();
  const count = (counts: Map<string, number>, what: string) => counts.set(what, (counts.get(what) ?? 0) + 1);
  const add = (node: ImportedNode): string => {
    if (!nodes.has(node.key)) nodes.set(node.key, node);
    return node.key;
  };

  let beside: string | undefined;
  const subscriptionNames = new Map<string, string>();
  const subscription = (id: string): string => {
    const key = `/subscriptions/${id}`;
    if (nodes.has(key)) return key;
    const label = subscriptionNames.get(id) ?? clean(id);
    add({
      key,
      type: "azure-subscription",
      label,
      idHint: `subscription-${label}`,
      ...(beside && { rightOf: beside }),
    });
    beside = key;
    return key;
  };
  for (const one of subscriptions) {
    const id = keyOf(one.id);
    if (!id) continue;
    const name = asText(one.name);
    if (name) subscriptionNames.set(id, clean(name));
    subscription(id);
  }

  const groupNames = new Map<string, string>();
  for (const one of groups) {
    const key = keyOf(one.id);
    const name = asText(one.name);
    if (key && name) groupNames.set(key, clean(name));
  }

  /** The Platform for whatever is in no subnet: its resource group, or else its subscription. */
  const groupOf = (row: Row): string | undefined => {
    const id = keyOf(row.id)!;
    const [, sub = keyOf(row.subscriptionId), group = keyOf(row.resourceGroup)] =
      /^\/subscriptions\/([^/]+)(?:\/resourcegroups\/([^/]+))?/.exec(id) ?? [];
    if (!sub) return undefined;
    const parent = subscription(sub);
    if (!group) return parent;
    const key = `${parent}/resourcegroups/${group}`;
    const label = groupNames.get(key) ?? clean(asText(row.resourceGroup) ?? group);
    return add({ key, type: "azure-resource-group", label, idHint: `resource-group-${label}`, parent });
  };

  // Each thing once, however many files or spellings it comes in.
  const things = new Map<string, { row: Row; armType: string; kind: Kind; isNeededOnly: boolean }>();
  for (const { row, isNeededOnly } of rows) {
    const key = keyOf(row.id);
    const armType = keyOf(row.type);
    if (!key || !armType || !ARM_TYPE.test(armType) || things.has(key)) continue;
    things.set(key, { row, armType, kind: kindOfArm(armType, asText(row.kind)), isNeededOnly });
  }

  const nameOf = (row: Row) => clean(asText(row.name) ?? keyOf(row.id)!.split("/").at(-1)!);

  /** Adds the Node of each subnet, and its network, the first time something needs it. */
  const subnets = new Map<string, () => string>();
  const networkOf = new Map<string, () => string | undefined>();
  const routed = new Map<string, Set<string>>();
  for (const [key, { row, armType, isNeededOnly }] of things) {
    if (armType !== NETWORK) continue;
    let made: string | undefined;
    const network = () => {
      const parent = groupOf(row);
      made ??= add({
        key,
        type: "azure-vnet",
        label: nameOf(row),
        idHint: `vnet-${nameOf(row)}`,
        ...(parent && { parent }),
      });
      return made;
    };
    const inside = asRows(row.subnets).flatMap((one) => {
      const name = asText(one.name);
      const subnet = keyOf(one.id) ?? (name && `${key}/subnets/${name.toLowerCase()}`);
      if (!subnet) return [];
      const label = clean(name ?? subnet.split("/").at(-1)!);
      const node = () =>
        add({ key: subnet, type: "azure-subnet", label, idHint: `subnet-${label}`, parent: network() });
      subnets.set(subnet, node);
      networkOf.set(subnet, network);
      const table = idOf(properties(one).routeTable);
      if (table) routed.set(table, (routed.get(table) ?? new Set()).add(subnet));
      return [node];
    });
    // One read only to place other things is drawn only if something stands on it.
    if (isNeededOnly) continue;
    network();
    for (const node of inside) node();
  }

  /** The subnets a thing is in, or serves, by the fields that say where it is. */
  const subnetsOf = (key: string, seen = new Set<string>()): string[] => {
    const thing = things.get(key);
    if (!thing || seen.has(key)) return [];
    seen.add(key);
    const { row, armType } = thing;
    if (armType === NSG || armType === NAT_GATEWAY) return asRows(row.subnets).flatMap((one) => keyOf(one.id) ?? []);
    if (armType === ROUTE_TABLE) return [...(routed.get(key) ?? [])];
    const own = [
      ...(keyOf(row.subnet) ? [keyOf(row.subnet)!] : []),
      ...subnetIn(row.ipConfigurations),
      ...subnetIn(row.gatewayConfigurations),
      ...subnetIn(row.frontends),
    ];
    if (own.length) return own;
    if (PLACED_BY_IDS.test(armType) && Array.isArray(row.ids))
      return row.ids.flatMap((id) => (subnets.has(keyOf(id) ?? "") ? keyOf(id)! : []));
    return primaryFirst(asRows(row.networkInterfaces)).flatMap((one) => {
      // A scale set writes its interfaces out; a VM names them.
      const written = subnetIn(properties(one).ipConfigurations);
      return written.length ? written : subnetsOf(idOf(one) ?? "", seen);
    });
  };

  const home = (key: string, armType: string, row: Row): string | undefined => {
    const found = [...new Set(subnetsOf(key))];
    if (armType === NAT_GATEWAY) {
      // It serves subnets rather than standing in one.
      const networks = new Set(found.flatMap((subnet) => networkOf.get(subnet)?.() ?? []));
      return networks.size === 1 ? [...networks][0] : groupOf(row);
    }
    const isShared = found.length > 1 && (armType === NSG || armType === ROUTE_TABLE);
    const subnet = isShared ? undefined : found.find((one) => subnets.has(one));
    return subnet ? subnets.get(subnet)!() : groupOf(row);
  };

  for (const [key, { row, armType, kind, isNeededOnly }] of things) {
    // Networks are drawn already, and the other Platforms don't come as resources.
    // What wasn't chosen isn't missed.
    if (kind.is === "platform" || (isNeededOnly && !all)) continue;
    if (kind.is === "plumbing" && !all) {
      count(leftOut, armType);
      continue;
    }
    const name = nameOf(row);
    const parent = home(key, armType, row);
    const prefix = kind.product ? armType.split("/").at(-1)! : kind.type.replace(/^azure-/, "");
    add({
      key,
      type: kind.type,
      label: kind.product ? `${name}\n${kind.product}` : name,
      idHint: `${prefix}-${name}`,
      ...(parent && { parent }),
      ...(kind.icon && { icon: kind.icon }),
    });
    if (kind.product) count(plainly, armType);
  }

  // An empty group would only be in the way, but mustn't go missing unsaid.
  for (const key of groupNames.keys())
    if (!nodes.has(key)) count(leftOut, "resource groups with nothing drawn in them");

  return {
    importType: "azure",
    nodes: [...nodes.values()],
    links: [],
    moved: [],
    notes: {
      warnings: unread.map(([file, why]) => `${file} ${why}, so it wasn't read. Run its command again.`),
      leftOut,
      plain: plainly,
    },
  };
};
