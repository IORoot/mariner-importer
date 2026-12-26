/** Each kind of thing that has a command of its own, and what that command asks Azure for. */

export interface AzureKind {
  /** Its results are saved as this, with `.json`. */
  readonly file: string;
  /** What `--types` can call it. */
  readonly names: readonly string[];
  /** Azure's own names for the types, in lower case. */
  readonly types: readonly string[];
  /** The two lines of comment above its command. */
  readonly reads: string;
  readonly use: string;
  /** Asked for besides what everything is asked for. Never tags, settings or anything that holds a secret. */
  readonly fields: readonly string[];
  /** The `file`s of what places it or joins it. */
  readonly needs?: readonly string[];
}

/**
 * The Azure ids inside a thing's properties, and nothing else from them: they are what joins it to others.
 * The pattern can't match a password or a connection string.
 */
export const IDS = 'ids = extract_all(@"(?i)(/subscriptions/[0-9a-f-]{36}(?:/[\\w.()-]+)+)", tostring(properties))';

/**
 * The ids of the identities a thing holds, its own and shared ones, by which role assignments name it. Nothing
 * secret comes with them.
 */
export const IDENTITY = ["principalId = identity.principalId", "userAssigned = identity.userAssignedIdentities"];

/** Only the names of the vaults that certificate settings point into: no certificate or secret comes with them. */
const CERTIFICATE_VAULTS =
  'vaults = extract_all(@"(?i)https://([a-z0-9-]+)\\.vault\\.", strcat(tostring(properties.sslCertificates), tostring(properties.trustedRootCertificates)))';

const NETWORKED = ["virtual-networks"];
const WIRED = ["network-interfaces", "virtual-networks"];

const kind = (
  file: string,
  names: string,
  types: string,
  [reads, use]: readonly [string, string],
  fields: readonly string[] = [IDS],
  needs?: readonly string[],
): AzureKind => ({
  file,
  names: names.split(" "),
  types: types.split(" ").map((type) => `microsoft.${type}`),
  reads,
  use,
  fields,
  ...(needs && { needs }),
});

/** A kind that is drawn by itself, so that all there is to say is what it is. */
const plain = (
  file: string,
  names: string,
  types: string,
  what: string,
  needs?: readonly string[],
  more: readonly string[] = [],
): AzureKind =>
  kind(
    file,
    names,
    types,
    [
      `Reads your ${what}: names, resource groups, and the ids of what each one uses.`,
      `Used to draw and join your ${what}. Skip it and none of them appear in the diagram.`,
    ],
    [IDS, ...more],
    needs,
  );

export const KINDS: readonly AzureKind[] = [
  kind(
    "virtual-networks",
    "vnet subnet",
    "network/virtualnetworks",
    [
      "Reads your virtual networks: their names, subnets and peerings.",
      "Used to draw networks and subnets, and join peers. Skip it and nothing stands in a network.",
    ],
    ["subnets = properties.subnets", "peerings = properties.virtualNetworkPeerings"],
  ),
  kind(
    "network-interfaces",
    "nic",
    "network/networkinterfaces",
    [
      "Reads your network interfaces: their subnet, security groups and the VM each belongs to.",
      "Used to put each VM in its subnet. Skip it and VMs stand in their resource groups instead.",
    ],
    [
      "ipConfigurations = properties.ipConfigurations",
      "securityGroup = properties.networkSecurityGroup.id",
      "virtualMachine = properties.virtualMachine.id",
    ],
    NETWORKED,
  ),
  kind(
    "virtual-machines",
    "vm",
    "compute/virtualmachines",
    [
      "Reads your virtual machines: their names, resource groups, network interfaces and disks.",
      "Used to draw each VM. Skip it and no VMs appear in the diagram.",
    ],
    [
      "networkInterfaces = properties.networkProfile.networkInterfaces",
      "osDisk = properties.storageProfile.osDisk.managedDisk.id",
      "dataDisks = properties.storageProfile.dataDisks",
      ...IDENTITY,
    ],
    WIRED,
  ),
  kind(
    "scale-sets",
    "vm-scale-set",
    "compute/virtualmachinescalesets",
    [
      "Reads your scale sets: their names and the subnets their machines join.",
      "Used to draw each scale set in its subnet. Skip it and none appear in the diagram.",
    ],
    ["networkInterfaces = properties.virtualMachineProfile.networkProfile.networkInterfaceConfigurations", ...IDENTITY],
    NETWORKED,
  ),
  plain("disks", "managed-disk", "compute/disks", "managed disks"),
  kind(
    "network-security-groups",
    "nsg",
    "network/networksecuritygroups",
    [
      "Reads your network security groups: what they guard, and their rules, with ports and addresses.",
      "Used to draw each one with its rules, which shows open ports. Skip it and none appear.",
    ],
    [
      "subnets = properties.subnets",
      "networkInterfaces = properties.networkInterfaces",
      "rules = properties.securityRules",
    ],
    WIRED,
  ),
  kind(
    "application-security-groups",
    "asg",
    "network/applicationsecuritygroups",
    [
      "Reads your application security groups: their names and resource groups.",
      "Used to draw each one and join it to its members. Skip it and none appear.",
    ],
    [],
    WIRED,
  ),
  kind(
    "load-balancers",
    "load-balancer",
    "network/loadbalancers",
    [
      "Reads your load balancers: their front ends and the machines behind them.",
      "Used to draw each one and join it to its back ends. Skip it and none appear.",
    ],
    ["frontends = properties.frontendIPConfigurations", "backends = properties.backendAddressPools"],
    WIRED,
  ),
  kind(
    "application-gateways",
    "app-gateway",
    "network/applicationgateways",
    [
      "Reads your application gateways: their subnet, front ends and back ends, and certificate vault names. No certificates.",
      "Used to draw each one and join it to what it serves. Skip it and none appear.",
    ],
    [
      "gatewayConfigurations = properties.gatewayIPConfigurations",
      "frontends = properties.frontendIPConfigurations",
      "backends = properties.backendAddressPools",
      CERTIFICATE_VAULTS,
      ...IDENTITY,
    ],
    WIRED,
  ),
  // A rule's match values come with it, as a query can't easily leave them behind. They aren't drawn.
  kind(
    "waf-policies",
    "waf",
    "network/applicationgatewaywebapplicationfirewallpolicies",
    [
      "Reads your web application firewall policies: their rules, what each matches, and gateways.",
      "Used to draw each one with its rules, joined to its gateway. Skip it and rules are missing.",
    ],
    [
      "customRules = properties.customRules",
      "managedRuleSets = properties.managedRules.managedRuleSets",
      "gateways = properties.applicationGateways",
      "listeners = properties.httpListeners",
      "pathRules = properties.pathBasedRules",
    ],
  ),
  kind(
    "private-endpoints",
    "private-endpoint",
    "network/privateendpoints",
    [
      "Reads your private endpoints: their subnet and the service each one reaches.",
      "Used to join services to your networks. Skip it and those links are missing.",
    ],
    [
      "subnet = properties.subnet.id",
      "connections = properties.privateLinkServiceConnections",
      "manualConnections = properties.manualPrivateLinkServiceConnections",
    ],
    NETWORKED,
  ),
  kind(
    "vpn-gateways",
    "vpn-gateway",
    "network/virtualnetworkgateways network/vpngateways",
    [
      "Reads your VPN and ExpressRoute gateways: their names and subnets.",
      "Used to draw each gateway in its network. Skip it and none appear.",
    ],
    ["ipConfigurations = properties.ipConfigurations"],
    NETWORKED,
  ),
  kind(
    "gateway-connections",
    "vpn-gateway expressroute",
    "network/connections network/localnetworkgateways",
    [
      "Reads which gateways connect to which, and your on-premises gateways. Never shared keys.",
      "Used to draw the links between sites. Skip it and those links are missing.",
    ],
    [
      "connectionType = properties.connectionType",
      "gateway = properties.virtualNetworkGateway1.id",
      "otherGateway = properties.virtualNetworkGateway2.id",
      "localGateway = properties.localNetworkGateway2.id",
      "circuit = properties.peer.id",
    ],
  ),
  plain("expressroute", "expressroute", "network/expressroutecircuits network/expressroutegateways", "ExpressRoute"),
  plain("bastions", "bastion", "network/bastionhosts", "bastion hosts", NETWORKED),
  plain("firewalls", "firewall", "network/azurefirewalls", "firewalls", NETWORKED),
  kind(
    "nat-gateways",
    "nat-gateway",
    "network/natgateways",
    [
      "Reads your NAT gateways: their names and the subnets they serve.",
      "Used to draw each one by its network. Skip it and none appear.",
    ],
    ["subnets = properties.subnets"],
    NETWORKED,
  ),
  plain("front-doors", "front-door", "network/frontdoors cdn/profiles", "Front Doors and CDN profiles"),
  plain(
    "dns",
    "dns",
    "network/dnszones network/privatednszones network/privatednszones/virtualnetworklinks network/dnsresolvers",
    "DNS zones and resolvers",
  ),
  kind(
    "web-apps",
    "app-service functions logic-apps",
    "web/sites web/staticsites web/hostingenvironments",
    [
      "Reads your web and function apps: their names, plans and subnets. Never their settings.",
      "Used to draw each app. Skip it and no apps appear in the diagram.",
    ],
    ["subnet = properties.virtualNetworkSubnetId", "plan = properties.serverFarmId", ...IDENTITY],
    NETWORKED,
  ),
  plain("kubernetes-clusters", "aks", "containerservice/managedclusters", "Kubernetes clusters", NETWORKED, IDENTITY),
  plain(
    "container-apps",
    "container-apps",
    "app/containerapps app/jobs app/managedenvironments",
    "container apps and their environments",
    NETWORKED,
    IDENTITY,
  ),
  plain("container-registries", "container-registry", "containerregistry/registries", "container registries"),
  plain("storage-accounts", "storage-account", "storage/storageaccounts", "storage accounts"),
  plain("sql-servers", "sql-database", "sql/servers sql/managedinstances", "SQL servers", NETWORKED),
  plain(
    "postgresql-servers",
    "postgresql",
    "dbforpostgresql/flexibleservers dbforpostgresql/servers dbforpostgresql/servergroupsv2",
    "PostgreSQL servers",
    NETWORKED,
  ),
  plain("cosmos-db", "cosmos-db", "documentdb/databaseaccounts", "Cosmos DB accounts"),
  plain("redis", "redis", "cache/redis cache/redisenterprise", "Redis caches", NETWORKED),
  plain("key-vaults", "key-vault", "keyvault/vaults keyvault/managedhsms", "key vaults"),
  plain("api-management", "api-management", "apimanagement/service", "API Management services", NETWORKED, IDENTITY),
  plain("service-bus", "service-bus", "servicebus/namespaces", "Service Bus namespaces"),
  plain("event-hubs", "event-hubs", "eventhub/namespaces", "Event Hubs namespaces"),
  kind(
    "event-grid",
    "event-grid",
    "eventgrid/topics eventgrid/domains eventgrid/systemtopics eventgrid/namespaces",
    [
      "Reads your Event Grid topics and domains: their names and what raises their events.",
      "Used to draw each one and join it to its source. Skip it and none appear.",
    ],
    ["source = properties.source", IDS],
  ),
  plain(
    "monitoring",
    "monitor",
    "operationalinsights/workspaces insights/components monitor/accounts",
    "monitoring workspaces",
  ),
  plain("logic-workflows", "logic-apps", "logic/workflows", "Logic Apps workflows", undefined, IDENTITY),
  plain("ai-services", "ai-foundry", "cognitiveservices/accounts", "AI services"),
];
