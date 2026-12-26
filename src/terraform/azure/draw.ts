/** Turns Azure resources into Nodes and Links: what is drawn, what it stands in, and what joins it to the rest. */
import type { ImportedLink, ImportedNode, Infrastructure, LinkOperator } from "../../infrastructure.ts";
import { within } from "../evaluate.ts";
import { Resource } from "../resource.ts";
import { isList, isMap, known, type Reference, textOf, type Value } from "../value.ts";
import type { Root, Workspace } from "../workspace.ts";
import { azureType, type Kind, kindOf, lookupType, productName } from "./types.ts";

/** A Node while it is being worked out. */
interface Drawn {
  readonly key: string;
  readonly kind: Kind;
  readonly label: string;
  readonly idHint: string;
  readonly parent?: Drawn;
  /** Made somewhere else, so drawn only if something here uses it. */
  readonly isExisting: boolean;
  /** Drawn only if something stands on it. */
  readonly isFrame: boolean;
}

/** What a `data` block has to share with a resource for the two to be the same thing. */
const NETWORK = "azurerm_virtual_network";
const SUBNET = "azurerm_subnet";
const GROUP = "azurerm_resource_group";
const IDENTITY = "azurerm_user_assigned_identity";

/** Attributes that say what a thing is called or where it is, not what it is joined to. */
const NOT_A_LINK =
  /^(location|name|tags|resource_group_(name|id)|parent_id|value|custom_data|user_data|network_rules|network_acls|network_rule_set|virtual_network_rule|ip_range_filter|subnets?|peerings|private_endpoints|diagnostic_settings|address_\w+)(\.|$)|ip_restriction/;
const NOT_A_USE = /^(location|tags|tenant_id|resource_group_name|address_space|address_prefixes)(\.|$)/;

/** The attribute by which a part of something names the whole. */
const WHOLE =
  /^(kubernetes_cluster_id|cdn_frontdoor_(profile|origin_group|endpoint)_id|loadbalancer_id|key_vault_id|key_vault_resource_id|managed_hsm_id|namespace_(id|name)|topic_(id|name)|storage_account_(id|name)|server_(id|name)|virtual_machine_id|app_service_id|function_app_id|account_name|cosmosdb_account_id|api_management_(id|name)|eventhub_name|eventhub_namespace_name|cognitive_account_id|container_registry_(id|name)|application_insights_id|private_dns_resolver_id|express_route_circuit_name|parent_id|workspace_id)$/;
/** Who may use what, written inside the thing itself. */
const PERMISSIONS = /^(access_polic(y|ies)|role_assignments)(\.|$)/;
/** Links there are too many of to draw unless asked: what they are called in the summary. */
const PERMISSION_LINKS = "permission links";
const SECURITY_GROUP_LINKS = "security group links";
const PRIVATE_DNS_LINKS = "private DNS links";
const JOINS = /_(association|attachment|connection|integration)$/;
/** Hidden things that join nothing worth a line. */
const NEVER_JOINS =
  /^azurerm_(monitor_|log_analytics_|management_lock|backup_)|_rule(_collection.*)?$|_record$|_extension$/;

/** Which way things call: a gateway calls apps, and apps call services. */
const RANKS: readonly (readonly [number, RegExp])[] = [
  [0, /^azure-(app-gateway|front-door|load-balancer|api-management)$/],
  [1, /^azure-(vm|vm-scale-set|app-service|functions|aks|container-apps|logic-apps)$/],
  [
    2,
    /^azure-(container-registry|storage-account|managed-disk|sql-database|postgresql|cosmos-db|redis|key-vault|service-bus|event-hubs|event-grid|monitor|ai-foundry)$/,
  ],
];
const CALLERS = /data factory|databricks|machine learning|container group|batch|synapse/i;
const SERVICES = /MySQL|MariaDB|search|app configuration|signalr|web pubsub/i;
const rankOf = ({ kind }: Drawn): number | undefined => {
  if (kind.product) return CALLERS.test(kind.product) ? 1 : SERVICES.test(kind.product) ? 2 : undefined;
  return RANKS.find(([, types]) => types.test(kind.type))?.[0];
};

const GENERIC = /^(this|main|default|example|res|resource|rg|vnet|snet|subnet|primary|self)$/i;

/** What it is called in Azure, if that is known. */
const nameOf = (resource: Resource): string | undefined =>
  textOf(resource.attribute("name")) || textOf(resource.attribute("domain_name")) || undefined;

/** A name from the code, as words. */
const asWords = (name: string) => name.replace(/^avm-(res|ptn)-/, "").replaceAll("_", " ");

const ENDPOINT_TARGET = /^private_service_connection(\.private_connection_resource_id)?$/;

/** What is drawn of one root. */
class RootDrawing {
  readonly root: Root;
  readonly #drawing: Drawing;
  readonly frame: Drawn | undefined;
  readonly resources: readonly Resource[];
  readonly #homes = new Map<Resource, Drawn>();
  readonly #platforms = new Map<Resource, Drawn>();
  readonly #named = new Map<string, Drawn>();
  readonly #subscriptions = new Map<string, Drawn>();

  constructor(drawing: Drawing, root: Root, resources: readonly Resource[], frame: Drawn | undefined) {
    this.#drawing = drawing;
    this.root = root;
    this.resources = resources;
    this.frame = frame;
  }

  key(address: string): string {
    return this.root.name === "." ? address : `${this.root.name}//${address}`;
  }

  subscription(resource: Resource): Drawn {
    const said = resource.body.provider;
    const written = typeof said === "string" ? said.replace(/^\$\{\s*|\s*\}$/g, "") : "azurerm";
    const provider = resource.module.provider(written.replace(/^azapi/, "azurerm"));
    const alias = provider.split(".")[1];
    let found = this.#subscriptions.get(provider);
    if (!found) {
      found = {
        key: this.key(`provider.${provider}`),
        kind: { is: "platform", type: "azure-subscription" },
        label: alias ? `Azure subscription (${alias})` : "Azure subscription",
        idHint: alias ? `subscription-${alias}` : "subscription",
        ...(this.frame && { parent: this.frame }),
        isExisting: false,
        isFrame: true,
      };
      this.#subscriptions.set(provider, found);
    }
    return found;
  }

  /** A Platform known only by its name. */
  #existing(type: string, name: string, parent: Drawn): Drawn {
    const at = `${type}|${parent.key}|${name.toLowerCase()}`;
    let found = this.#named.get(at);
    if (!found) {
      const real = this.resources.find(
        (one) =>
          one.mode === "resource" &&
          azureType(one) === type &&
          textOf(one.attribute("name"))?.toLowerCase() === name.toLowerCase(),
      );
      const kind: Kind = { is: "platform", type: type === GROUP ? "azure-resource-group" : "azure-vnet" };
      found = real
        ? this.platform(real)
        : {
            key: this.key(`existing.${type}.${name}`),
            kind,
            label: `${name} (existing)`,
            idHint: `${type === GROUP ? "resource-group" : "vnet"}-${name}`,
            parent,
            isExisting: true,
            isFrame: true,
          };
      this.#named.set(at, found);
    }
    return found;
  }

  platform(resource: Resource): Drawn {
    let found = this.#platforms.get(resource);
    if (!found) {
      const isExisting = resource.mode === "data";
      // The same thing may be looked up in several modules.
      const name = textOf(resource.attribute("name"));
      const parent = this.home(resource);
      if (isExisting && name && azureType(resource) !== SUBNET) {
        found = this.#existing(azureType(resource), name, parent);
      } else {
        const same = isExisting && name ? `${SUBNET}|${parent.key}|${name}` : undefined;
        found = (same && this.#named.get(same)) || {
          ...this.#drawing.describe(resource),
          key: this.key(resource.address),
          parent,
          isExisting,
          isFrame: false,
        };
        if (same) this.#named.set(same, found);
      }
      this.#platforms.set(resource, found);
    }
    return found;
  }

  /** What a resource stands on. */
  home(resource: Resource): Drawn {
    let found = this.#homes.get(resource);
    if (!found) {
      // Two things that each name the other stop here.
      this.#homes.set(resource, this.subscription(resource));
      found = this.#findHome(resource);
      this.#homes.set(resource, found);
    }
    return found;
  }

  #findHome(resource: Resource): Drawn {
    const type = azureType(resource);
    if (type === GROUP) return this.subscription(resource);
    if (type === SUBNET) {
      const network = this.#here(resource, NETWORK, /./);
      if (network) return network;
      const name = textOf(resource.attribute("virtual_network_name"));
      if (name) return this.#existing(NETWORK, name, this.#group(resource) ?? this.subscription(resource));
    } else if (type !== NETWORK) {
      const subnets = this.#drawing
        .subnetsOf(resource)
        .filter((subnet) => subnet.module.root === this.root)
        .map((subnet) => this.platform(subnet));
      const [first, ...rest] = [...new Set(subnets)];
      if (first && !(rest.length && type === "azurerm_network_security_group")) {
        // A NAT gateway serves subnets rather than standing in one.
        return type === "azurerm_nat_gateway" ? first.parent! : first;
      }
    }
    return this.#group(resource) ?? this.subscription(resource);
  }

  /** The first thing of one type a resource names, if it is drawn in this root. */
  #here(resource: Resource, type: string, at: RegExp): Drawn | undefined {
    for (const mention of resource.mentions) {
      if (!at.test(mention.at)) continue;
      const target = this.#drawing.actual(mention.reference);
      if (azureType(target) === type && target !== resource && target.module.root === this.root)
        return this.platform(target);
    }
    return undefined;
  }

  #group(resource: Resource, depth = 0): Drawn | undefined {
    const named = this.#here(resource, GROUP, /^(resource_group|parent_id|scope)/);
    if (named) return named;
    const name = textOf(resource.attribute("resource_group_name"));
    if (name) return this.#existing(GROUP, name, this.subscription(resource));
    if (depth > 4) return undefined;
    // A part has no resource group of its own: it is in that of the whole.
    for (const { at, reference } of resource.mentions) {
      if (NOT_A_LINK.test(at) && !at.startsWith("parent_id")) continue;
      const whole = this.#drawing.actual(reference);
      if (
        whole === resource ||
        whole.module.root !== this.root ||
        !(/(_id|_name|\.resource_id|\.id)$/.test(at) || ENDPOINT_TARGET.test(at))
      )
        continue;
      const group = this.#group(whole, depth + 1);
      if (group) return group;
    }
    return undefined;
  }
}

class Drawing {
  readonly #workspace: Workspace;
  readonly #all: boolean;
  readonly #allLinks: boolean;
  readonly #roots = new Map<Root, RootDrawing>();
  readonly #parts = new Map<Resource, readonly Resource[]>();
  readonly #kinds = new Map<Resource, Kind>();
  readonly #actual = new Map<Resource, Resource>();
  readonly #byName = new Map<string, Resource[]>();
  readonly #nodes = new Map<Resource, Drawn>();
  /** What says which subnet something else is in: associations, by what they join. */
  readonly #joined = new Map<Resource, Resource[]>();
  readonly #users = new Map<Resource, Resource[]>();
  readonly #links = new Map<string, ImportedLink & { readonly ends: readonly [Drawn, Drawn] }>();

  /** Links left out, and what they are, by what they join. */
  readonly #hidden = new Map<string, string>();
  readonly #privateZones = new Set<Drawn>();

  constructor(workspace: Workspace, all: boolean, allLinks: boolean) {
    this.#workspace = workspace;
    this.#all = all;
    this.#allLinks = allLinks;
  }

  kind(resource: Resource): Kind {
    let kind = this.#kinds.get(resource);
    if (!kind) this.#kinds.set(resource, (kind = kindOf(resource, this.#all)));
    return kind;
  }

  /** Subnets, peerings and private endpoints written inside something else. */
  #partsOf(resource: Resource): Resource[] {
    const type = azureType(resource);
    const kinds: [string, string, Readonly<Record<string, string>>][] =
      type === NETWORK
        ? [
            ["subnet", SUBNET, { virtual_network_name: "${whole.name}" }],
            ["subnets", SUBNET, { virtual_network_name: "${whole.name}" }],
            ["peerings", "azurerm_virtual_network_peering", { virtual_network_name: "${whole.name}" }],
          ]
        : [["private_endpoints", "azurerm_private_endpoint", { private_service_connection: "${whole.id}" }]];
    return kinds.flatMap(([attribute, partType, extra]) => {
      const written = resource.attribute(attribute);
      const { data } = written ?? {};
      const items: [string, Value][] = isMap(data)
        ? [...data]
        : isList(data)
          ? data.map((one, at) => [(isMap(one.data) && textOf(one.data.get("name"))) || String(at), one])
          : [];
      return items.flatMap(([key, item]) => {
        if (!isMap(item.data)) return [];
        const names = [...item.data.keys()].filter((name) => /^[a-z_][\w-]*$/i.test(name));
        const address = `${resource.address}.${attribute}["${key}"]`;
        return new Resource({
          module: resource.module,
          mode: "resource",
          type: partType,
          name: key,
          many: false,
          body: { ...Object.fromEntries(names.map((name) => [name, `\${item.${name}}`])), ...extra },
          scope: within(
            resource.module.scope,
            new Map([
              ["item", item],
              ["whole", known(resource)],
            ]),
          ),
          address,
          block: address,
        });
      });
    });
  }

  /** What a reference is really to: a part of the resource, or what a `data` block looks up. */
  actual({ resource, path }: Reference): Resource {
    const part = this.#parts
      .get(resource)
      ?.find((one) => /^subnets?\./.test(path) && path.split(".")[1] === one.name && azureType(one) === SUBNET);
    return part ?? this.#actual.get(resource) ?? resource;
  }

  /** Everything that must be known, and match, for two to be the same thing. */
  #identity(resource: Resource): string | undefined {
    const type = azureType(resource);
    const name = nameOf(resource);
    if (!name || resource.instance.many) return undefined;
    if (type === GROUP) return `${type}|${name}`.toLowerCase();
    const network = () =>
      resource.mentions
        .map(({ reference }) => reference.resource)
        .find((one) => azureType(one) === NETWORK && one !== resource);
    const group =
      textOf(resource.attribute("resource_group_name")) ??
      (type === SUBNET ? textOf(network()?.attribute("resource_group_name")) : undefined);
    if (!group) return undefined;
    if (type !== SUBNET) return `${lookupType(type)}|${group}|${name}`.toLowerCase();
    const inside = textOf(resource.attribute("virtual_network_name")) ?? textOf(network()?.attribute("name"));
    return inside ? `${type}|${group}|${inside}|${name}`.toLowerCase() : undefined;
  }

  /** Subnets a resource is in, by itself, through its network interface, or because an association says so. */
  subnetsOf(resource: Resource, depth = 0): Resource[] {
    const own = resource.mentions.flatMap(({ at, reference }) => {
      if (NOT_A_LINK.test(at)) return [];
      const target = this.actual(reference);
      const type = azureType(target);
      if (type === SUBNET) return [target];
      const carries =
        type === "azurerm_network_interface" || (type === "azurerm_container_app_environment" && target !== resource);
      return carries && depth < 3 ? this.subnetsOf(target, depth + 1) : [];
    });
    if (own.length) return [...new Set(own)];
    if (depth >= 3) return [];
    const joined = (this.#joined.get(resource) ?? []).flatMap((join) =>
      azureType(join) === SUBNET ? [join] : this.subnetsOf(join, depth + 1),
    );
    return [...new Set(joined)];
  }

  describe(resource: Resource): Pick<Drawn, "kind" | "label" | "idHint"> {
    const kind = this.kind(resource);
    const { key, many } = resource.instance;
    const module = resource.module.names.at(-1);
    const isVague = GENERIC.test(resource.name);
    const product = kind.product ?? productName(azureType(resource));
    const plainName =
      typeof key === "string" && (isVague || kind.is === "platform")
        ? key
        : isVague
          ? asWords(module ?? product)
          : // A Verified Module is named after what it makes, which its product says better.
            resource.name.startsWith("avm-res-")
            ? product
            : asWords(resource.name);
    const endpointOf =
      azureType(resource) === "azurerm_private_endpoint"
        ? resource.mentions.find(({ at }) => ENDPOINT_TARGET.test(at))?.reference
        : undefined;
    const target = endpointOf && this.actual(endpointOf);
    const described =
      target && target !== resource
        ? this.describe(target)
            .label.split("\n")[0]!
            .replace(/ (\(existing\)|×N)$/, "")
        : undefined;
    const said = nameOf(resource) ?? (described && `${described} endpoint`);
    const name = `${said || plainName}${many ? " ×N" : ""}${resource.mode === "data" ? " (existing)" : ""}`;
    const short =
      kind.type === "rectangle"
        ? azureType(resource).replace(/^(azurerm|azapi)_/, "")
        : kind.type.replace(/^azure-/, "");
    const plainId = [
      isVague ? module : undefined,
      resource.name.replace(/^avm-(res|ptn)-/, ""),
      kind.is === "platform" ? key : undefined,
    ]
      .filter((part) => part !== undefined)
      .join("-")
      .replaceAll("_", "-");
    return {
      kind,
      label: kind.product && product !== name ? `${name}\n${product}` : name,
      // `hub-vnet` already says that it is a VNet.
      idHint: [`-${plainId}-`.includes(`-${short}-`) ? undefined : short, plainId]
        .filter((part) => part !== undefined)
        .join("-"),
    };
  }

  /** What stands for a resource on the diagram: itself, or for a part, the whole. */
  #nodeOf(resource: Resource, depth = 0): Drawn | undefined {
    const node = this.#nodes.get(resource);
    if (node || depth > 4) return node;
    if (azureType(resource) === "azurerm_network_interface") {
      return this.#users
        .get(resource)
        ?.map((user) => this.#nodes.get(user))
        .find((one) => one);
    }
    const whole = resource.mentions.find(({ at, reference }) => WHOLE.test(at) && this.actual(reference) !== resource);
    return whole && this.#nodeOf(this.actual(whole.reference), depth + 1);
  }

  /** Who acts as a principal: a resource with its own identity, or those given a shared one. */
  #actorsOf(resource: Resource): Drawn[] {
    if (azureType(resource) !== IDENTITY) return [this.#nodeOf(resource)].flatMap((one) => one ?? []);
    const users = (this.#users.get(resource) ?? []).flatMap((user) => this.#nodeOf(user) ?? []);
    return [...new Set(users)].filter((user) => rankOf(user) === 1);
  }

  #link(
    from: Drawn | undefined,
    to: Drawn | undefined,
    operator?: LinkOperator,
    label?: string,
    isPermission = false,
  ): void {
    if (!from || !to || from === to) return;
    for (const [a, b] of [
      [from, to],
      [to, from],
    ] as const) {
      for (let at = a.parent; at; at = at.parent) if (at === b) return;
    }
    let ends: [Drawn, Drawn] = [from, to];
    let drawn = operator;
    if (!drawn) {
      const [a, b] = [rankOf(from), rankOf(to)];
      const calls = a !== undefined && b !== undefined && (a !== b || a === 1);
      drawn = calls ? "-->" : "---";
      if (calls && a > b) ends = [to, from];
    }
    const pair = ends
      .map((end) => end.key)
      .sort()
      .join(" & ");
    const detail = isPermission
      ? PERMISSION_LINKS
      : ends.some(({ kind }) => kind.type === "azure-nsg")
        ? SECURITY_GROUP_LINKS
        : ends.some((end) => this.#privateZones.has(end))
          ? PRIVATE_DNS_LINKS
          : undefined;
    if (detail && !this.#allLinks) {
      this.#hidden.set(pair, detail);
      return;
    }
    const before = this.#links.get(pair);
    // An arrow says more than a line, and a label more than none.
    if (before && !(before.operator === "---" && drawn !== "---") && (before.label || !label)) return;
    if (before && before.operator !== "---" && drawn === "---") return;
    this.#links.set(pair, {
      key: pair,
      from: ends[0].key,
      to: ends[1].key,
      operator: drawn,
      ...((label ?? before?.label) && { label: label ?? before!.label! }),
      ends,
    });
  }

  /** The Links one resource is the reason for. */
  #linksOf(resource: Resource): void {
    const type = azureType(resource);
    const targets = (at: RegExp) =>
      resource.mentions.filter((mention) => at.test(mention.at)).map(({ reference }) => this.actual(reference));
    const nodes = (at: RegExp) => targets(at).flatMap((one) => this.#nodeOf(one) ?? []);

    if (type === "azurerm_role_assignment" || type === "azurerm_key_vault_access_policy") {
      const label = textOf(resource.attribute("role_definition_name"));
      for (const actor of targets(/^(principal_id|object_id)$/).flatMap((one) => this.#actorsOf(one)))
        for (const scope of nodes(/^(scope|key_vault_id)$/))
          if (scope.kind.is !== "platform") this.#link(actor, scope, "-->", label, true);
      return;
    }
    if (type === "azurerm_virtual_network_peering") {
      const networks = (at: RegExp) =>
        targets(at)
          .filter((one) => azureType(one) === NETWORK)
          .map((one) => this.#nodeOf(one));
      this.#link(networks(/^virtual_network/)[0], networks(/^remote_virtual_network/)[0], "<-->", "Peering");
      return;
    }
    if (type === "azurerm_virtual_network_gateway_connection") {
      const [from, to] = [nodes(/^virtual_network_gateway_id$/)[0], nodes(/^(peer_|local_|express_)/)[0]];
      this.#link(from, to, "<-->", textOf(resource.attribute("type")));
      return;
    }
    if (/^azurerm_eventgrid_(system_topic_)?event_subscription$/.test(type)) {
      const source = nodes(/^(scope|system_topic|topic_name)/)[0];
      for (const end of nodes(/endpoint/)) this.#link(source, end, "-->", "Events");
      return;
    }
    if (type === "azurerm_private_endpoint") {
      const own = this.#nodeOf(resource);
      for (const end of nodes(ENDPOINT_TARGET)) this.#link(own, end, "-->");
      for (const zone of nodes(/^private_dns_zone/)) this.#link(own, zone, "---");
      for (const subnet of nodes(/^subnet_/)) this.#link(own, subnet, "---");
      return;
    }
    if (type === "azurerm_private_dns_zone_virtual_network_link") {
      const zone = targets(/^private_dns_zone/)[0];
      const network = targets(/^virtual_network_id$/).find((one) => azureType(one) === NETWORK);
      this.#link(zone && this.#nodeOf(zone), network && this.#nodeOf(network), "---");
      return;
    }
    if (NEVER_JOINS.test(type) || type === IDENTITY) return;

    const isDrawn = this.kind(resource).is !== "plumbing";
    if (!isDrawn && JOINS.test(type)) {
      const [first, ...rest] = [...new Set(nodes(/_ids?$/))];
      for (const other of rest) this.#link(first, other);
      return;
    }
    const own = this.#nodeOf(resource);
    if (!own) return;
    for (const { at, reference } of resource.mentions) {
      if (NOT_A_LINK.test(at) || NOT_A_USE.test(reference.path)) continue;
      const target = this.actual(reference);
      if (azureType(target) === GROUP) continue;
      // Naming a subnet's network says no more than naming the subnet.
      if (azureType(target) === NETWORK && (own.kind.is === "platform" || !/network/.test(at))) continue;
      if (azureType(target) === "azurerm_eventgrid_system_topic" && own === this.#nodeOf(target)) continue;
      const end = this.#nodeOf(target);
      if (type === "azurerm_eventgrid_system_topic" && /source/.test(at)) this.#link(end, own, "-->", "Events");
      else this.#link(own, end, undefined, undefined, PERMISSIONS.test(at));
    }
  }

  draw(): Omit<Infrastructure, "importType" | "moved" | "notes"> & {
    readonly leftOut: Map<string, number>;
    readonly plain: Map<string, number>;
  } {
    const leftOut = new Map<string, number>();
    const plain = new Map<string, number>();
    const count = (counts: Map<string, number>, name: string) => counts.set(name, (counts.get(name) ?? 0) + 1);

    for (const root of this.#workspace.roots) {
      const resources = root.resources.flatMap((one) => {
        const parts = this.#partsOf(one);
        if (parts.length) this.#parts.set(one, parts);
        return [one, ...parts];
      });
      const frame: Drawn | undefined =
        this.#workspace.roots.length > 1
          ? {
              key: `root//${root.name}`,
              kind: { is: "platform", type: "zone" },
              label: root.name === "." ? "Root" : root.name,
              idHint: root.name === "." ? "root" : `root-${root.name}`,
              isExisting: false,
              isFrame: true,
            }
          : undefined;
      this.#roots.set(root, new RootDrawing(this, root, resources, frame));
    }
    const everything = [...this.#roots.values()].flatMap((root) => root.resources);

    // Which `data` blocks look up something that is being imported too.
    for (const one of everything) {
      const identity = one.mode === "resource" ? this.#identity(one) : undefined;
      if (identity) this.#byName.set(identity, [...(this.#byName.get(identity) ?? []), one]);
    }
    for (const one of everything) {
      const identity = one.mode === "data" ? this.#identity(one) : undefined;
      const matches = identity ? this.#byName.get(identity) : undefined;
      if (matches?.length === 1) this.#actual.set(one, matches[0]!);
    }

    const note = (map: Map<Resource, Resource[]>, key: Resource, value: Resource) => {
      const list = map.get(key) ?? [];
      map.set(key, list);
      if (!list.includes(value)) list.push(value);
    };
    for (const one of everything) {
      const type = azureType(one);
      const ends = one.mentions.map(({ at, reference }) => [at, this.actual(reference)] as const);
      for (const [at, end] of ends) {
        if (azureType(end) === IDENTITY && /identit/.test(at)) note(this.#users, end, one);
        if (azureType(end) === "azurerm_network_interface" && /^network_interface_ids?$/.test(at) && !JOINS.test(type))
          note(this.#users, end, one);
        // A subnet may name its own security group.
        if (type === SUBNET && /security_group/.test(at)) note(this.#joined, end, one);
      }
      if (!JOINS.test(type)) continue;
      const place = ends.find(
        ([at, end]) =>
          /subnet_id$|network_interface_id$/.test(at) && [SUBNET, "azurerm_network_interface"].includes(azureType(end)),
      )?.[1];
      for (const [, end] of ends) if (place && end !== place) note(this.#joined, end, place);
    }

    const drawn = new Map<string, Drawn>();
    const groups = new Map<string, { root: RootDrawing; home: Drawn; members: Resource[] }>();
    for (const root of this.#roots.values()) {
      for (const one of root.resources) {
        const { is } = this.kind(one);
        if (is === "plumbing") {
          if (one.mode === "resource")
            count(
              leftOut,
              one.isModule && !one.type.startsWith("azurerm_")
                ? "helper modules"
                : one.type.replace("azurerm_module_part_rule", "parts of modules"),
            );
          continue;
        }
        if (this.#actual.has(one)) continue;
        if (is === "platform") {
          this.#nodes.set(one, root.platform(one));
          continue;
        }
        const home = root.home(one);
        // The same existing thing may be looked up in several places.
        const identity = one.mode === "data" ? this.#identity(one) : undefined;
        const block = `${root.root.name}|${home.key}|${identity ?? one.block}`;
        const group = groups.get(block) ?? { root, home, members: [] };
        groups.set(block, group);
        group.members.push(one);
      }
    }
    const homes = new Map<string, number>();
    for (const { root, members } of groups.values()) {
      const at = root.key(members[0]!.block);
      homes.set(at, (homes.get(at) ?? 0) + 1);
    }
    for (const { root, home, members } of groups.values()) {
      const [first] = members;
      const isExisting = first!.mode === "data";
      const described = this.describe(first!);
      const many = members.length > 1 && !isExisting;
      const block = root.key(first!.block);
      const product = described.kind.product ? `\n${described.kind.product}` : "";
      const node: Drawn = {
        ...described,
        ...(many && { label: `${this.#sharedName(members)} ×${members.length}${product}` }),
        // One block may be spread over several Platforms.
        key: homes.get(block)! > 1 ? `${block} @ ${home.key}` : block,
        parent: home,
        isExisting,
        isFrame: false,
      };
      for (const one of members) this.#nodes.set(one, node);
      if (azureType(first!) === "azurerm_private_dns_zone") this.#privateZones.add(node);
      if (described.kind.type === "rectangle" && !isExisting) count(plain, first!.type);
    }

    for (const one of everything) if (one.mode === "resource") this.#linksOf(one);
    // The two may still be joined for another reason.
    for (const [pair, name] of this.#hidden) if (!this.#links.has(pair)) count(leftOut, name);

    const linked = new Set([...this.#links.values()].flatMap(({ ends }) => ends));
    const add = (node: Drawn) => {
      if (drawn.has(node.key)) return;
      if (node.parent) add(node.parent);
      drawn.set(node.key, node);
    };
    for (const node of this.#nodes.values()) if ((!node.isExisting && !node.isFrame) || linked.has(node)) add(node);

    // Roots stand side by side.
    const frames = [...drawn.values()].filter((node) => node.kind.type === "zone");
    const nodes = [...drawn.values()].map((node): ImportedNode => {
      const { key, kind, label, idHint, parent } = node;
      const before = frames[frames.indexOf(node) - 1];
      return {
        key,
        type: kind.type,
        label,
        idHint,
        ...(parent && { parent: parent.key }),
        ...(kind.icon && { icon: kind.icon }),
        ...(before && { rightOf: before.key }),
      };
    });
    const links = [...this.#links.values()].map(({ ends: _ends, ...link }) => link);
    return { nodes, links, leftOut, plain };
  }

  /** What to call several of a kind: the block's own name, as theirs differ. */
  #sharedName(members: readonly Resource[]): string {
    const names = new Set(members.map(nameOf));
    const [only] = names;
    if (names.size === 1 && only) return only;
    const { name, module } = members[0]!;
    return asWords(GENERIC.test(name) ? (module.names.at(-1) ?? productName(azureType(members[0]!))) : name);
  }
}

export const drawAzure = (workspace: Workspace, all: boolean, allLinks: boolean) =>
  new Drawing(workspace, all, allLinks).draw();
