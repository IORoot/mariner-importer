/** Turns what was read from Azure into Nodes and Links: what is drawn, what it stands in and what joins it. */
import {
  type ImportedLink,
  type ImportedNode,
  type Infrastructure,
  linkKey,
  type LinkMeaning,
  type LinkOperator,
} from "../infrastructure.ts";
import { asRow, asRows, asText, PLACE, type Results, type Row } from "./read.ts";
import { callOf, type Kind, kindOfArm, rankOf } from "./types.ts";

export interface DrawOptions {
  /** Draw fittings too. */
  readonly all?: boolean;
  /** Draw the Links that are usually too many to read. `all` does too. */
  readonly allLinks?: boolean;
  /** `resource-group` stands everything but subnets in its resource group, joined to its subnet. */
  readonly groupBy?: "network" | "resource-group";
  /** Join every Node that any flags could have an end stand for, for an update to tell which Links are still so. */
  readonly everyEnd?: boolean;
}

/** Anything else isn't a type of Azure's, and is left alone. */
const ARM_TYPE = /^[a-z0-9.-]+(\/[a-z0-9_.-]+)+$/;
const NETWORK = "microsoft.network/virtualnetworks";
const NSG = "microsoft.network/networksecuritygroups";
const WAF_POLICY = "microsoft.network/applicationgatewaywebapplicationfirewallpolicies";
const ROUTE_TABLE = "microsoft.network/routetables";
const NAT_GATEWAY = "microsoft.network/natgateways";
const INTERFACE = "microsoft.network/networkinterfaces";
const CONNECTION = "microsoft.network/connections";
const PRIVATE_ENDPOINT = "microsoft.network/privateendpoints";
const PRIVATE_ZONE = "microsoft.network/privatednszones";
const BASTION = "microsoft.network/bastionhosts";
const MACHINE = "microsoft.compute/virtualmachines";
const PUBLIC_IP = "microsoft.network/publicipaddresses";
const EXTENSION = "microsoft.compute/virtualmachines/extensions";
const DISK = "microsoft.compute/disks";
const AVAILABILITY_SET = "microsoft.compute/availabilitysets";
const PLAN = "microsoft.web/serverfarms";
const APP_GATEWAY = "microsoft.network/applicationgateways";
const VAULT = "microsoft.keyvault/vaults";
/** What can be a Part, in the order they stand beside what they belong to. */
const PART_ORDER = [INTERFACE, PUBLIC_IP, DISK, EXTENSION, AVAILABILITY_SET, PLAN];
/** What a public IP can belong to. Others, such as a DNS record or a traffic manager, only point at it. */
const HOLDS_IP =
  /^microsoft\.network\/(networkinterfaces|virtualnetworkgateways|vpngateways|applicationgateways|bastionhosts|loadbalancers|azurefirewalls|natgateways)$/;
/** A resource's id, up to the name of the whole that any part of it belongs to. */
const WHOLE_ID = /^\/subscriptions\/[^/]+(\/resourcegroups\/[^/]+)?\/providers\/[^/]+\/[^/]+\/[^/]+/;
/** Where Azure Resource Graph, and so the diagram, stops. */
const CANT_SHOW = `What the commands can't show, so a missing link doesn't mean there is no connection:
  what an app connects to, if only its settings or connection strings say
  what Event Grid triggers, where Azure Resource Graph doesn't hold the subscription
  what is inside a service, such as queues, containers and tables
  what runs inside a Kubernetes cluster
  whether anything really passes along a link`;
/** What lives in a subnet but says so only among the ids it holds. Others merely allow one in. */
const PLACED_BY_IDS =
  /^microsoft\.(network\/(bastionhosts|azurefirewalls)|containerservice\/managedclusters|app\/managedenvironments|apimanagement\/service|cache\/redis|sql\/managedinstances|dbforpostgresql\/flexibleservers)$/;

/** Folded into what it belongs to, unless all is drawn or it is chosen by name. */
export const isFitting = (armType: string, kind: Kind = kindOfArm(armType)) =>
  armType === CONNECTION || kind.is === "plumbing";

/** Names go into a diagram of one statement to a line, and into a terminal. */
const clean = (text: string) => text.replace(/[\p{Cc}\u2028\u2029]+/gu, " ");

/** Azure isn't consistent about the case of ids, so a key is the id in lower case. */
const keyOf = (id: unknown): string | undefined => asText(id)?.toLowerCase();
const idOf = (reference: unknown) => keyOf(asRow(reference).id);
const properties = (row: unknown) => asRow(asRow(row).properties);

/** One address, written alone or as a range of one; a range or a service tag is none. */
const addressOf = (value: unknown): string | undefined =>
  // Not `node:net`: nothing here may be able to open a connection.
  /^((?:\d{1,3}\.){3}\d{1,3})(?:\/32)?$|^([\da-f]*:[\da-f:]+)(?:\/128)?$/
    .exec(asText(value)?.toLowerCase() ?? "")
    ?.slice(1)
    .find(Boolean);
/** The single addresses a rule names on one side. */
const addressesIn = (one: unknown, several: unknown): string[] =>
  [one, ...(Array.isArray(several) ? several : [])].flatMap((value) => addressOf(value) ?? []);

/** Which way a rule goes, what it says, and the single addresses it names at each end. */
interface RuleNames {
  readonly meaning: "allows" | "denies" | undefined;
  readonly way: string;
  readonly sources: readonly string[];
  readonly destinations: readonly string[];
}

/** A group's rules, highest priority first, each said without its addresses. Built-in ones aren't asked for. */
const rulesOf = (group: Row) =>
  asRows(group.rules)
    .flatMap((one) => {
      const name = asText(one.name);
      if (!name) return [];
      const { access, direction, priority, destinationPortRange, destinationPortRanges } = properties(one);
      const several = Array.isArray(destinationPortRanges) ? destinationPortRanges : [];
      const ports = [destinationPortRange, ...several].flatMap((port) => asText(port) ?? []).join(", ");
      const way = direction === "Inbound" ? "in" : direction === "Outbound" ? "out" : "";
      const said = [asText(access), ports === "*" ? "any port" : ports, way].filter(Boolean).join(" ");
      const order = typeof priority === "number" ? priority : Number.MAX_SAFE_INTEGER;
      const number = typeof priority === "number" ? `${priority} ` : "";
      const { sourceAddressPrefix, sourceAddressPrefixes } = properties(one);
      const { destinationAddressPrefix, destinationAddressPrefixes } = properties(one);
      const names: RuleNames = {
        meaning: access === "Allow" ? "allows" : access === "Deny" ? "denies" : undefined,
        way,
        sources: addressesIn(sourceAddressPrefix, sourceAddressPrefixes),
        destinations: addressesIn(destinationAddressPrefix, destinationAddressPrefixes),
      };
      return [{ name, order, names, label: `${clean(said)}\n${number}${clean(name)}` }];
    })
    .sort((a, b) => a.order - b.order || a.name.localeCompare(b.name));
/** A firewall policy's own rules, lowest number first as Azure runs them, then its managed rule sets. */
const policyRulesOf = (policy: Row) => [
  ...asRows(policy.customRules)
    .flatMap((one) => {
      const name = asText(one.name);
      if (!name) return [];
      const said = [asText(one.action), one.state === "Disabled" && "(disabled)"].filter(Boolean).join(" ");
      const order = typeof one.priority === "number" ? one.priority : Number.MAX_SAFE_INTEGER;
      const number = typeof one.priority === "number" ? `${one.priority} ` : "";
      const label = `${clean(said)}\n${number}${clean(name)}`;
      return [{ part: `customrules/${name}`, name, order, label }];
    })
    .sort((a, b) => a.order - b.order || a.name.localeCompare(b.name)),
  ...asRows(policy.managedRuleSets).flatMap((one) => {
    const type = asText(one.ruleSetType);
    if (!type) return [];
    const name = [type, asText(one.ruleSetVersion)].filter(Boolean).join(" ");
    // By type alone, so that a new version is the same rule set.
    return [{ part: `managedrulesets/${type}`, name, label: `Managed rules\n${clean(name)}` }];
  }),
];
const primaryFirst = (rows: Row[]) =>
  [...rows].sort((a, b) => Number(properties(b).primary === true) - Number(properties(a).primary === true));
const subnetIn = (configurations: unknown) =>
  primaryFirst(asRows(configurations)).flatMap((one) => idOf(properties(one).subnet) ?? []);
/** Every id held anywhere in a value. A stack, as a file may nest very deep. */
const idsIn = (value: unknown): string[] => {
  const found: string[] = [];
  const left = [value];
  while (left.length) {
    const one = left.pop();
    if (typeof one === "string") {
      if (/^\/subscriptions\//i.test(one)) found.push(one.toLowerCase());
    } else if (one !== null && typeof one === "object") for (const inner of Object.values(one)) left.push(inner);
  }
  return found;
};

export const drawAzure = (
  { subscriptions, groups, assignments, roles, publicIps, rows, unread, fittings }: Results,
  { all = false, allLinks = false, groupBy, everyEnd = false }: DrawOptions = {},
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
    const [, sub = keyOf(row.subscriptionId), group = keyOf(row.resourceGroup)] = PLACE.exec(id) ?? [];
    if (!sub) return undefined;
    const parent = subscription(sub);
    if (!group) return parent;
    const key = `${parent}/resourcegroups/${group}`;
    const label = groupNames.get(key) ?? clean(asText(row.resourceGroup) ?? group);
    return add({
      key,
      type: "azure-resource-group",
      label,
      idHint: `resource-group-${label}`,
      parent,
    });
  };

  // Each thing once, however many files or spellings it comes in.
  const things = new Map<
    string,
    { row: Row; armType: string; kind: Kind; isNeededOnly: boolean; isUnchosen: boolean }
  >();
  const used = new Set(rows.flatMap(({ row }) => asRows(row.networkInterfaces).flatMap((one) => idOf(one) ?? [])));
  for (const { row, isNeededOnly, isUnchosen = false, isElsewhere } of rows) {
    const key = keyOf(row.id);
    const armType = keyOf(row.type);
    if (!key || !armType || !ARM_TYPE.test(armType) || things.has(key)) continue;
    // Another group's interface is only there to place what was chosen.
    if (isElsewhere && armType === INTERFACE && !used.has(key)) continue;
    things.set(key, {
      row,
      armType,
      kind: kindOfArm(armType, asText(row.kind)),
      isNeededOnly,
      isUnchosen,
    });
  }

  const nameOf = (row: Row) => clean(asText(row.name) ?? keyOf(row.id)!.split("/").at(-1)!);

  /** Adds the Node of each subnet, and its network, the first time something needs it. */
  const subnets = new Map<string, () => string>();
  const networkOf = new Map<string, () => string | undefined>();
  const networks = new Map<string, () => string>();
  const routed = new Map<string, Set<string>>();
  for (const [key, { row, armType, isNeededOnly, isUnchosen }] of things) {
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
    networks.set(key, network);
    const inside = asRows(row.subnets).flatMap((one) => {
      const name = asText(one.name);
      const subnet = keyOf(one.id) ?? (name && `${key}/subnets/${name.toLowerCase()}`);
      if (!subnet) return [];
      const label = clean(name ?? subnet.split("/").at(-1)!);
      const node = () =>
        add({
          key: subnet,
          type: "azure-subnet",
          label,
          idHint: `subnet-${label}`,
          parent: network(),
        });
      subnets.set(subnet, node);
      networkOf.set(subnet, network);
      const table = idOf(properties(one).routeTable);
      if (table) routed.set(table, (routed.get(table) ?? new Set()).add(subnet));
      return [node];
    });
    // One read only to place other things is drawn only if something stands on it.
    if (isNeededOnly || isUnchosen) continue;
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

  const isByGroup = groupBy === "resource-group";
  /** What would stand in a subnet, with the subnet, when it stands in its resource group instead. */
  const placed: (readonly [string, string])[] = [];
  const home = (key: string, armType: string, row: Row): string | undefined => {
    const found = [...new Set(subnetsOf(key))];
    // Beside the networks, not in them: a group guards, it doesn't stand anywhere.
    if (armType === NSG) return groupOf(row);
    if (armType === NAT_GATEWAY && !isByGroup) {
      // It serves subnets rather than standing in one.
      const served = new Set(found.flatMap((subnet) => networkOf.get(subnet)?.() ?? []));
      return served.size === 1 ? [...served][0] : groupOf(row);
    }
    const isShared = found.length > 1 && armType === ROUTE_TABLE;
    const subnet = isShared ? undefined : found.find((one) => subnets.has(one));
    if (subnet && !isByGroup) return subnets.get(subnet)!();
    if (subnet) placed.push([key, subnets.get(subnet)!()]);
    if (isByGroup) return groupOf(row);
    // A developer bastion names its network and no subnet.
    const network = armType === BASTION ? idsIn(row.ids).find((id) => networks.has(id)) : undefined;
    return network ? networks.get(network)!() : groupOf(row);
  };

  /** The machine or scale set each network interface belongs to. */
  const owners = new Map<string, string>();
  for (const [key, { row, armType }] of things) {
    const machine = armType === INTERFACE ? keyOf(row.virtualMachine) : undefined;
    if (machine) owners.set(key, machine);
    // A security group lists the interfaces it guards, which makes them no part of it.
    if (armType !== NSG) for (const one of asRows(row.networkInterfaces)) if (idOf(one)) owners.set(idOf(one)!, key);
  }

  /** What each thing that may be a Part belongs to. */
  const belongs = new Map<string, Set<string>>();
  const belongsTo = (part: string | undefined, owner: string | undefined, types: RegExp | string) => {
    const armType = things.get(owner ?? "")?.armType;
    if (!part || !things.has(part) || !armType) return;
    if (typeof types === "string" ? armType !== types : !types.test(armType)) return;
    belongs.set(part, (belongs.get(part) ?? new Set()).add(owner!));
  };
  /** A public IP's holder says so, or it names its holder; an interface stands for its machine. */
  const holdsIp = (ip: string, holder: string) => {
    if (HOLDS_IP.test(things.get(holder)?.armType ?? "")) belongsTo(ip, owners.get(holder) ?? holder, /./);
  };
  /** A disk of two machines belongs to neither. */
  const disks = new Map<string, Set<string>>();
  for (const [key, { row, armType }] of things) {
    if (armType === INTERFACE) belongsTo(key, owners.get(key), MACHINE);
    if (armType === EXTENSION) belongsTo(key, key.replace(/\/extensions\/[^/]+$/, ""), MACHINE);
    if (armType === MACHINE)
      for (const disk of [keyOf(row.osDisk), ...asRows(row.dataDisks).map((one) => idOf(one.managedDisk))])
        if (disk) disks.set(disk, (disks.get(disk) ?? new Set()).add(key));
    if (armType === AVAILABILITY_SET) for (const id of idsIn(row.ids)) belongsTo(key, id, MACHINE);
    if (keyOf(row.plan)) belongsTo(keyOf(row.plan), key, /^microsoft\.web\//);
    if (armType === PUBLIC_IP) for (const id of idsIn(row.ids)) holdsIp(key, WHOLE_ID.exec(id)?.[0] ?? "");
    else
      for (const id of idsIn(row))
        if (things.get(WHOLE_ID.exec(id)?.[0] ?? "")?.armType === PUBLIC_IP) holdsIp(WHOLE_ID.exec(id)![0], key);
  }
  for (const [disk, machines] of disks) if (machines.size === 1) belongsTo(disk, [...machines][0], MACHINE);

  let hasNoRules = false;
  let hasNoPolicyRules = false;
  let hasNoVaults = false;
  /** What each security group rule names, by its key. */
  const named: { key: string; group: string; rule: RuleNames }[] = [];
  const kinds = new Map<string, Kind>();
  /** The Nodes each Part is drawn beside. */
  const parts = new Map<string, string[]>();
  const rank = (armType: string) => PART_ORDER.indexOf(armType) + 1;
  // What Parts belong to first, then the Parts in the order they stand.
  for (const [key, { row, armType, kind, isNeededOnly, isUnchosen }] of [...things].sort(
    ([, a], [, b]) => rank(a.armType) - rank(b.armType),
  )) {
    // Networks are drawn already, and the other Platforms don't come as resources.
    // What wasn't chosen isn't missed.
    if (kind.is === "platform" || isUnchosen || (isNeededOnly && !all)) continue;
    const of = [...(belongs.get(key) ?? [])].filter((owner) => kinds.has(owner));
    // A route table belongs to the subnet it stands in, or those it is joined to.
    const isWanted = of.length > 0 || (armType === ROUTE_TABLE && routed.has(key));
    // A connection is the Link between two gateways, not a thing.
    if (isFitting(armType, kind) && !isWanted && !all && !fittings?.has(armType)) {
      count(leftOut, armType);
      continue;
    }
    const name = nameOf(row);
    // A Part stands by what it belongs to, not in the subnet.
    const parent = of.length ? groupOf(row) : home(key, armType, row);
    kinds.set(key, kind);
    if (of.length) parts.set(key, of);
    const prefix = kind.product ? armType.split("/").at(-1)! : kind.type.replace(/^azure-/, "");
    add({
      key,
      type: kind.type,
      label: kind.product ? `${name}\n${kind.product}` : name,
      idHint: `${prefix}-${name}`,
      ...(parent && { parent }),
      ...(of.length && { partOf: of[0]! }),
      ...(kind.icon && { icon: kind.icon }),
    });
    if (kind.product) count(plainly, armType);
    if (armType !== NSG && armType !== WAF_POLICY) continue;
    // Results from before rules were asked for don't have the column at all.
    if (armType === NSG && !("rules" in row)) hasNoRules = true;
    if (armType === WAF_POLICY && !("customRules" in row)) hasNoPolicyRules = true;
    const rules: { part: string; name: string; label: string; names?: RuleNames }[] =
      armType === NSG
        ? rulesOf(row).map((rule) => ({ ...rule, part: `securityrules/${rule.name}` }))
        : policyRulesOf(row);
    for (const rule of rules) {
      if (rule.names) named.push({ key: `${key}/${rule.part.toLowerCase()}`, group: key, rule: rule.names });
      add({
        key: `${key}/${rule.part.toLowerCase()}`,
        type: armType === NSG ? "azure-nsg-rule" : "rectangle",
        label: rule.label,
        idHint: `rule-${nameOf(row)}-${rule.name}`,
        parent: key,
      });
    }
  }

  const unreadIds = new Set<string>();
  /** The Node that stands for an id: its own, or that of what it is a part or fitting of. All of them, if `everyEnd`. */
  const nodesOf = (id: string, owned = new Set<string>()): string[] => {
    const whole = WHOLE_ID.exec(id)?.[0];
    if (!whole) return [];
    const found: string[] = [];
    for (let at = id; at.length >= whole.length; at = at.replace(/\/[^/]*\/[^/]*$/, "")) {
      // What names a Part means what it belongs to.
      const of = parts.get(at);
      if (of && !everyEnd) return [of[0]!];
      if (of) found.push(...of);
      if (nodes.has(at)) {
        found.push(at);
        if (!everyEnd) return found;
      }
      if (subnets.has(at)) return found;
      const thing = things.get(at);
      if (thing?.armType === INTERFACE) {
        const owner = owners.get(at);
        if (owner !== undefined && owner !== at && !owned.has(owner)) found.push(...nodesOf(owner, owned.add(owner)));
        return found;
      }
      if (thing && at === whole) return found;
    }
    if (!found.length) unreadIds.add(whole);
    return found;
  };

  const links = new Map<string, ImportedLink>();
  /** Links left out, and what they are, by what they join. */
  const hidden = new Map<string, string>();
  const showAll = all || allLinks;
  const isWithin = (inner: string, outer: string) => {
    for (let at = nodes.get(inner)?.parent; at; at = nodes.get(at)?.parent) if (at === outer) return true;
    return false;
  };
  /** The first reason two things are joined is the one drawn, so those that say most come first. */
  const link = (
    from: string | undefined,
    to: string | undefined,
    operator?: LinkOperator,
    label?: string,
    isPermission = false,
    // Where something stands, said as a Link: never one of those too many to read.
    isPlacing = false,
    meaning?: LinkMeaning,
  ) => {
    if (!from || !to || from === to || isWithin(from, to) || isWithin(to, from)) return;
    const pair = linkKey([from, to]);
    if (links.has(pair)) return;
    const ends = [from, to];
    const isOf = (type: string) => ends.some((end) => things.get(end)?.armType === type);
    const detail = isPlacing
      ? ""
      : isPermission && !showAll
        ? "permission links"
        : isOf(PRIVATE_ZONE) && !showAll
          ? "private DNS links"
          : "";
    if (detail) {
      hidden.set(pair, detail);
      return;
    }
    let drawn = operator;
    if (!drawn) {
      const [a, b] = ends.map((end) => kinds.get(end));
      const call = callOf(a && rankOf(a), b && rankOf(b));
      drawn = call ? "-->" : "---";
      if (call === "back") ends.reverse();
    }
    links.set(pair, {
      key: pair,
      from: ends[0]!,
      to: ends[1]!,
      operator: drawn,
      ...(label && { label }),
      ...(isOf(NSG) ? { meaning: "guards" } : meaning && { meaning }),
    });
  };
  /** Both ends are looked up, so that each one that wasn't read is counted. */
  const join = (from: unknown, to: unknown, operator?: LinkOperator, label?: string) => {
    const [starts, ends] = [from, to].map((id) => nodesOf(keyOf(id) ?? ""));
    for (const a of starts!) for (const b of ends!) link(a, b, operator, label);
  };

  // Before the other joins, as the gateway's identity may have a role on the same vault.
  const vaults = new Map(
    [...things].flatMap(([key, { row, armType }]) => (armType === VAULT ? [[nameOf(row).toLowerCase(), key]] : [])),
  );
  for (const [key, { row, armType }] of things) {
    if (armType !== APP_GATEWAY) continue;
    // Results from before vault names were asked for don't have the column at all.
    if (!("vaults" in row)) hasNoVaults = true;
    for (const name of Array.isArray(row.vaults) ? row.vaults : []) {
      const said = asText(name)?.toLowerCase();
      if (!said) continue;
      const vault = vaults.get(said);
      if (!vault) unreadIds.add(`vault ${said}`);
      else for (const to of nodesOf(vault)) link(key, to, "-->", "Certificates", false, false, "certificate");
    }
  }
  for (const [from, to] of placed) link(from, to, "---", undefined, false, true);
  for (const [part, of] of parts) for (const owner of of) link(owner, part, undefined, undefined, false, false, "part");
  // A group on a subnet guards each machine in it, and is joined to the subnet only if it has none.
  const covered = new Set<string>();
  const machines = [...owners].flatMap(([card, owner]) => {
    if (things.get(owner)?.armType !== MACHINE || !nodes.has(owner)) return [];
    return subnetsOf(card).map((subnet) => [subnet, owner] as const);
  });
  for (const [key, { row, armType }] of things) {
    if (armType !== NSG || !nodes.has(key)) continue;
    for (const subnet of asRows(row.subnets).flatMap((one) => keyOf(one.id) ?? [])) {
      const inside = machines.filter(([one]) => one === subnet);
      for (const [, machine] of inside) link(key, machine, "---");
      if (inside.length) covered.add(`${key} ${subnet}`);
      else subnets.get(subnet)?.();
    }
  }
  for (const [key, { row, armType }] of things) {
    if (armType === NETWORK)
      for (const one of asRows(row.peerings)) join(key, idOf(properties(one).remoteVirtualNetwork), "<-->", "Peering");
    if (armType === CONNECTION) {
      const type = asText(row.connectionType);
      join(row.gateway, row.otherGateway ?? row.localGateway ?? row.circuit, "<-->", type && clean(type));
    }
    if (armType === PRIVATE_ENDPOINT)
      for (const one of [...asRows(row.connections), ...asRows(row.manualConnections)])
        join(key, properties(one).privateLinkServiceId, "-->");
    if (armType.startsWith("microsoft.eventgrid/") && row.source != null) join(row.source, key, "-->", "Events");
  }
  // Then any other id of something drawn. A network's subnets list what is in them, which is placing, not joining.
  for (const [key, { row, armType }] of things) {
    if (armType === NETWORK || armType === CONNECTION) continue;
    // What a rule names gives no join.
    const { id: _own, ids, rules: _rules, customRules: _custom, managedRuleSets: _managed, ...held } = row;
    // A subnet among the ids found inside is one that is let in, by a firewall rule: no join.
    const found = [...idsIn(held), ...idsIn(ids).filter((id) => !id.includes("/subnets/"))];
    // An update is told of the subnet too, so that a Link to it stays when a machine arrives.
    for (const id of found) if (everyEnd || !covered.has(`${key} ${id}`)) join(key, id);
  }
  const publicById = new Map(publicIps.map((one) => [keyOf(one.id), addressOf(one.address)]));
  /** The private addresses of each drawn VM, and the network each is in. */
  const addresses: { vm: string; address: string; network: string }[] = [];
  /** And the public ones, which are in none. */
  const publics: { vm: string; address: string }[] = [];
  for (const [card, vm] of owners) {
    const nic = things.get(card);
    if (nic?.armType !== INTERFACE || things.get(vm)?.armType !== MACHINE || !nodes.has(vm)) continue;
    for (const one of asRows(nic.row.ipConfigurations)) {
      const address = addressOf(properties(one).privateIPAddress);
      const network = idOf(properties(one).subnet)?.replace(/\/subnets\/[^/]+$/, "");
      if (address && network) addresses.push({ vm, address, network });
      const open = publicById.get(idOf(properties(one).publicIPAddress));
      if (open) publics.push({ vm, address: open });
    }
  }
  const peers = new Map<string, Set<string>>();
  for (const [key, { row, armType }] of things) {
    if (armType !== NETWORK) continue;
    for (const one of asRows(row.peerings)) {
      const other = idOf(properties(one).remoteVirtualNetwork);
      if (!other) continue;
      peers.set(key, (peers.get(key) ?? new Set()).add(other));
      peers.set(other, (peers.get(other) ?? new Set()).add(key));
    }
  }
  /** A rule that names VMs stands once for each, joined to it. */
  for (const { key, group, rule } of named) {
    const { meaning, way, sources, destinations } = rule;
    if (!meaning || !way) continue;
    const guarded = new Set(
      [...links.values()].flatMap(({ from, to, meaning }) =>
        meaning === "guards" && (from === group || to === group) ? [from === group ? to : from] : [],
      ),
    );
    const own = addresses.filter((one) => guarded.has(one.vm));
    const networks = new Set([
      ...own.map((one) => one.network),
      ...asRows(things.get(group)!.row.subnets).flatMap((one) => keyOf(one.id)?.replace(/\/subnets\/[^/]+$/, "") ?? []),
    ]);
    /** The guarded side means only what the group guards. */
    const ownPublic = publics.filter((one) => guarded.has(one.vm));
    const inside = (address: string) =>
      [...own, ...ownPublic].flatMap((one) => (one.address === address ? [one.vm] : []));
    /** The other side means a public address anywhere, or the one VM with it in a network or a peer; two are no answer. */
    const reached = (address: string) => [
      ...publics.flatMap((one) => (one.address === address ? [one.vm] : [])),
      ...[...networks].flatMap((network) => {
        const near = new Set([network, ...(peers.get(network) ?? [])]);
        const found = new Set(
          addresses.flatMap((one) => (one.address === address && near.has(one.network) ? [one.vm] : [])),
        );
        return found.size === 1 ? [...found] : [];
      }),
    ];
    const into = destinations.flatMap(way === "in" ? inside : reached);
    const outOf = sources.flatMap(way === "in" ? reached : inside);
    if (!into.length && !outOf.length) continue;
    const node = nodes.get(key)!;
    nodes.delete(key);
    for (const vm of new Set([...into, ...outOf])) {
      const copy = add({ ...node, key: `${key} @ ${vm}`, about: vm });
      const [from, to] = into.includes(vm) ? [copy, vm] : [vm, copy];
      link(from, to, "-->", undefined, false, false, meaning);
    }
  }

  /** The things that hold each identity, by its id. One shared by several is held by each. */
  const holders = new Map<string, string[]>();
  for (const [key, { row }] of things) {
    if (!nodes.has(key)) continue;
    for (const one of [row, ...Object.values(asRow(row.userAssigned)).map(asRow)]) {
      const identity = keyOf(one.principalId);
      if (identity) holders.set(identity, [...(holders.get(identity) ?? []), key]);
    }
  }
  // By the GUID alone: an assignment may write a role's id under its scope, and the list of roles doesn't.
  const guidOf = (id: unknown) => keyOf(id)?.split("/").at(-1) ?? "";
  const roleNames = new Map(roles.map((role) => [guidOf(role.id), asText(role.roleName)]));
  const permitted = new Map<string, { from: string; to: string; names: Set<string> }>();
  for (const one of assignments) {
    const scope = keyOf(one.scope);
    if (!scope) continue;
    if (!WHOLE_ID.test(scope)) {
      count(leftOut, "roles over a whole resource group or subscription");
      continue;
    }
    const held = holders.get(keyOf(one.principalId) ?? "");
    if (!held) {
      count(leftOut, "roles of identities that nothing drawn holds");
      continue;
    }
    const targets = nodesOf(scope);
    const name = clean(roleNames.get(guidOf(one.roleDefinitionId)) ?? "Unnamed role");
    for (const to of targets)
      for (const from of held) {
        const pair = `${from} ${to}`;
        const found = permitted.get(pair) ?? { from, to, names: new Set<string>() };
        permitted.set(pair, found);
        found.names.add(name);
      }
  }
  for (const { from, to, names } of permitted.values()) link(from, to, "-->", [...names].sort().join(", "), true);
  for (const [pair, detail] of hidden) if (!links.has(pair)) count(leftOut, detail);
  if (unreadIds.size) leftOut.set("ids of things that weren't read", unreadIds.size);

  // An empty group would only be in the way, but mustn't go missing unsaid.
  for (const key of groupNames.keys())
    if (!nodes.has(key)) count(leftOut, "resource groups with nothing drawn in them");

  return {
    importType: "azure",
    ...(isByGroup && { groupBy }),
    nodes: [...nodes.values()],
    links: [...links.values()],
    moved: [],
    notes: {
      warnings: [
        ...unread.map(([file, why, isDrawn]) => {
          const so = isDrawn ? ". What it holds is drawn, and nothing is removed because of it" : ", so it wasn't read";
          return `${file} ${why}${so}. Run its command again.`;
        }),
        ...(hasNoRules
          ? [
              "network-security-groups.json holds no rules, as its command didn't ask for them then. Write the commands again with --commands and --force, and run those for network-security-groups.json and public-ip-addresses.json.",
            ]
          : []),
        ...(hasNoPolicyRules
          ? [
              "The results hold no rules for your web application firewall policies, as they weren't asked for then. Write the commands again with --commands and --force, and run the one for waf-policies.json.",
            ]
          : []),
        ...(hasNoVaults
          ? [
              "application-gateways.json holds no vault names, as its command didn't ask for them then. Write the commands again with --commands and --force, and run the one for application-gateways.json.",
            ]
          : []),
      ],
      leftOut,
      plain: plainly,
      footnote: CANT_SHOW,
    },
  };
};
