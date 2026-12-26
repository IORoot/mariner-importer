/** What each Azure resource is in Mariner, by Terraform's name for its type and by Azure's own. */

export interface Kind {
  readonly is: "platform" | "object" | "plumbing";
  /** The Mariner Entity type. */
  readonly type: string;
  /** What to call it when Mariner has no type for it. */
  readonly product?: string;
  readonly icon?: string;
}

export const PLATFORMS: Readonly<Record<string, string>> = {
  azurerm_resource_group: "azure-resource-group",
  azurerm_virtual_network: "azure-vnet",
  azurerm_subnet: "azure-subnet",
};

/** By Mariner type, without `azure-`; each without `azurerm_`. */
const OBJECTS: Readonly<Record<string, string>> = {
  vm: "virtual_machine linux_virtual_machine windows_virtual_machine",
  "vm-scale-set":
    "virtual_machine_scale_set linux_virtual_machine_scale_set windows_virtual_machine_scale_set orchestrated_virtual_machine_scale_set",
  "app-service": "app_service linux_web_app windows_web_app static_site static_web_app app_service_environment_v3",
  functions: "function_app linux_function_app windows_function_app function_app_flex_consumption",
  aks: "kubernetes_cluster",
  "container-apps": "container_app container_app_job container_app_environment",
  "container-registry": "container_registry",
  "storage-account": "storage_account",
  "managed-disk": "managed_disk",
  "sql-database": "mssql_server mssql_managed_instance sql_server",
  postgresql: "postgresql_server postgresql_flexible_server cosmosdb_postgresql_cluster",
  "cosmos-db": "cosmosdb_account",
  redis: "redis_cache redis_enterprise_cluster managed_redis",
  "app-gateway": "application_gateway",
  "load-balancer": "lb",
  "front-door": "frontdoor cdn_frontdoor_profile",
  "vpn-gateway": "virtual_network_gateway vpn_gateway",
  expressroute: "express_route_circuit express_route_gateway",
  dns: "dns_zone private_dns_zone private_dns_resolver",
  bastion: "bastion_host",
  "nat-gateway": "nat_gateway",
  "private-endpoint": "private_endpoint",
  firewall: "firewall",
  nsg: "network_security_group",
  "key-vault": "key_vault key_vault_managed_hardware_security_module",
  "api-management": "api_management",
  "service-bus": "servicebus_namespace",
  "event-hubs": "eventhub_namespace",
  "event-grid": "eventgrid_topic eventgrid_domain eventgrid_system_topic eventgrid_namespace",
  "logic-apps": "logic_app_workflow logic_app_standard",
  monitor: "log_analytics_workspace application_insights monitor_workspace",
  "ai-foundry": "ai_foundry cognitive_account ai_services",
};

export const TYPES: ReadonlyMap<string, string> = new Map(
  Object.entries(OBJECTS).flatMap(([type, names]) =>
    names.split(" ").map((name) => [`azurerm_${name}`, `azure-${type}`] as const),
  ),
);

/** Top-level resources that are settings or fittings, not something to draw. */
export const PLUMBING =
  /^azurerm_(network_interface|public_ip|public_ip_prefix|route_table|ip_group|user_assigned_identity|service_plan|app_service_plan|firewall_policy|web_application_firewall_policy|availability_set|proximity_placement_group|disk_encryption_set|snapshot|image|shared_image.*|ssh_public_key|network_watcher.*|network_ddos_protection_plan|application_security_group|dev_test_global_vm_shutdown_schedule|maintenance_.*|monitor_.*|log_analytics_.*|portal_dashboard|dashboard|capacity_reservation.*|dedicated_host.*|cdn_frontdoor_.*|databricks_access_connector|resource_group_.*|virtual_machine_.*|automation_.+|private_link_service|application_insights_.*|.*_(association|connection|rule|link|certificate|extension|policy|slot|node_pool|run_command))$/;

/** Drawn as plain shapes even though they don't look like top-level resources. */
export const PLAIN = /^azurerm_(local_network_gateway|traffic_manager_profile|virtual_hub|virtual_wan|cdn_profile)$/;

const ICONS: readonly (readonly [RegExp, string])[] = [
  [/mysql/, "mysql"],
  [/mariadb/, "mariadb"],
  [/databricks/, "databricks"],
  [/grafana/, "grafana"],
  [/elastic/, "elasticsearch"],
  [/datadog/, "datadog"],
  [/kafka|confluent/, "apachekafka"],
  [/hadoop/, "apachehadoop"],
  [/spark/, "apachespark"],
  [/hbase/, "apachehbase"],
  [/cassandra/, "apachecassandra"],
  [/mongo/, "mongodb"],
  [/nginx/, "nginx"],
  [/redhat_openshift/, "redhatopenshift"],
];

const SPELLINGS: Readonly<Record<string, string>> = {
  mysql: "MySQL",
  mariadb: "MariaDB",
  iothub: "IoT Hub",
  hdinsight: "HDInsight",
  cdn: "CDN",
  dns: "DNS",
  api: "API",
  vpn: "VPN",
  ip: "IP",
  vm: "VM",
  netapp: "NetApp",
  nginx: "NGINX",
  sql: "SQL",
  mssql: "SQL",
  hpc: "HPC",
  wan: "WAN",
};

/** `azurerm_mysql_flexible_server` as "MySQL flexible server". */
export const productName = (type: string): string => {
  const words = type.replace(/^(azurerm|azapi)_/, "").split("_");
  // A word such as `constructor`, from a file that was read, is only a word.
  const said = words.map((word) => (Object.hasOwn(SPELLINGS, word) ? SPELLINGS[word] : word)).join(" ");
  return said.charAt(0).toUpperCase() + said.slice(1);
};

/**
 * Fittings, and things with no command of their own, that Mariner can still show: by its type without `azure-`,
 * Terraform's names without `azurerm_`, then Azure's own.
 */
const MODELS: Readonly<Record<string, readonly [string, string]>> = {
  "public-ip": ["public_ip", "network/publicipaddresses"],
  "network-interface": ["network_interface", "network/networkinterfaces"],
  "route-table": ["route_table", "network/routetables"],
  "availability-set": ["availability_set", "compute/availabilitysets"],
  "app-service-plan": ["service_plan app_service_plan", "web/serverfarms"],
  "mysql-flexible-server": ["mysql_flexible_server", "dbformysql/flexibleservers"],
  "recovery-services-vault": ["recovery_services_vault", "recoveryservices/vaults"],
  "log-analytics-query-pack": ["log_analytics_query_pack", "operationalinsights/querypacks"],
};
const MODELLED: ReadonlyMap<string, string> = new Map(
  Object.entries(MODELS).flatMap(([type, [terraform, arm]]) =>
    [...terraform.split(" ").map((name) => `azurerm_${name}`), `microsoft.${arm}`].map(
      (name) => [name, `azure-${type}`] as const,
    ),
  ),
);

export const plain = (type: string): Kind => {
  const model = MODELLED.get(type);
  if (model) return { is: "object", type: model };
  const icon = ICONS.find(([pattern]) => pattern.test(type))?.[1];
  return {
    is: "object",
    type: "rectangle",
    product: productName(type),
    ...(icon && { icon }),
  };
};

/** Which way things call: a gateway calls apps, and apps call services. */
const RANKS: readonly (readonly [number, RegExp])[] = [
  [0, /^azure-(app-gateway|front-door|load-balancer|api-management)$/],
  [1, /^azure-(vm|vm-scale-set|app-service|functions|aks|container-apps|logic-apps)$/],
  [
    2,
    /^azure-(container-registry|storage-account|managed-disk|sql-database|postgresql|cosmos-db|redis|key-vault|mysql-flexible-server|service-bus|event-hubs|event-grid|monitor|ai-foundry)$/,
  ],
];
const CALLERS = /data factory|databricks|machine learning|container group|batch|synapse/i;
const SERVICES = /MySQL|MariaDB|search|app configuration|signalr|web pubsub/i;
/** Where it comes in a call: lower calls higher. */
export const rankOf = (kind: Kind): number | undefined => {
  if (kind.product) return CALLERS.test(kind.product) ? 1 : SERVICES.test(kind.product) ? 2 : undefined;
  return RANKS.find(([, types]) => types.test(kind.type))?.[0];
};

/** The way a call goes between the first rank and the second: ahead, back or neither. */
export const callOf = (a: number | undefined, b: number | undefined): "ahead" | "back" | undefined =>
  a === undefined || b === undefined || (a === b && a !== 1) ? undefined : a > b ? "back" : "ahead";

/** By Mariner type, without `azure-`, what Azure itself calls it; each without `microsoft.`, in lower case. */
const ARM_OBJECTS: Readonly<Record<string, string>> = {
  vm: "compute/virtualmachines",
  "vm-scale-set": "compute/virtualmachinescalesets",
  // Function and logic apps are sites too: their `kind` says which.
  "app-service": "web/sites web/staticsites web/hostingenvironments",
  aks: "containerservice/managedclusters",
  "container-apps": "app/containerapps app/jobs app/managedenvironments",
  "container-registry": "containerregistry/registries",
  "storage-account": "storage/storageaccounts",
  "managed-disk": "compute/disks",
  "sql-database": "sql/servers sql/managedinstances",
  postgresql: "dbforpostgresql/flexibleservers dbforpostgresql/servers dbforpostgresql/servergroupsv2",
  "cosmos-db": "documentdb/databaseaccounts",
  redis: "cache/redis cache/redisenterprise",
  "app-gateway": "network/applicationgateways",
  "load-balancer": "network/loadbalancers",
  "front-door": "network/frontdoors cdn/profiles",
  "vpn-gateway": "network/virtualnetworkgateways network/vpngateways",
  expressroute: "network/expressroutecircuits network/expressroutegateways",
  dns: "network/dnszones network/privatednszones network/dnsresolvers",
  bastion: "network/bastionhosts",
  "nat-gateway": "network/natgateways",
  "private-endpoint": "network/privateendpoints",
  firewall: "network/azurefirewalls network/applicationgatewaywebapplicationfirewallpolicies",
  nsg: "network/networksecuritygroups",
  "key-vault": "keyvault/vaults keyvault/managedhsms",
  "api-management": "apimanagement/service",
  "service-bus": "servicebus/namespaces",
  "event-hubs": "eventhub/namespaces",
  "event-grid": "eventgrid/topics eventgrid/domains eventgrid/systemtopics eventgrid/namespaces",
  "logic-apps": "logic/workflows",
  monitor: "operationalinsights/workspaces insights/components monitor/accounts",
  "ai-foundry": "cognitiveservices/accounts",
};

const ARM_PLATFORMS: Readonly<Record<string, string>> = {
  "resources/subscriptions/resourcegroups": "azure-resource-group",
  "resources/resourcegroups": "azure-resource-group",
  "network/virtualnetworks": "azure-vnet",
  "network/virtualnetworks/subnets": "azure-subnet",
};

/** Every one of Azure's type names that Mariner has a type for. */
export const ARM_TYPES: ReadonlyMap<string, string> = new Map([
  ...Object.entries(ARM_PLATFORMS).map(([name, type]) => [`microsoft.${name}`, type] as const),
  ...Object.entries(ARM_OBJECTS).flatMap(([type, names]) =>
    names.split(" ").map((name) => [`microsoft.${name}`, `azure-${type}`] as const),
  ),
]);

/** Fittings among Azure's own names. So is any part of something: a type with a third name. */
const ARM_PLUMBING =
  /^microsoft\.(network\/(networkinterfaces|publicipaddresses|publicipprefixes|routetables|ipgroups|firewallpolicies|networkwatchers|ddosprotectionplans|privatelinkservices)|managedidentity\/userassignedidentities|web\/(serverfarms|certificates|connections)|compute\/(availabilitysets|proximityplacementgroups|diskencryptionsets|snapshots|images|galleries|sshpublickeys|restorepointcollections|capacityreservationgroups|hostgroups)|insights\/(?!components$).*|alertsmanagement\/.*|operationsmanagement\/solutions|portal\/dashboards|devtestlab\/schedules|databricks\/accessconnectors|maintenance\/.*|automation\/.*)$/;

/** Products Mariner has no type for, where Azure's name runs the words together. */
const ARM_PRODUCTS: Readonly<Record<string, string>> = {
  "appconfiguration/configurationstores": "App configuration",
  "batch/batchaccounts": "Batch account",
  "compute/availabilitysets": "Availability set",
  "compute/virtualmachines/extensions": "VM extension",
  "containerinstance/containergroups": "Container group",
  "databricks/workspaces": "Databricks workspace",
  "datafactory/factories": "Data factory",
  "dbformariadb/servers": "MariaDB server",
  "dbformysql/flexibleservers": "MySQL flexible server",
  "dbformysql/servers": "MySQL server",
  "devices/iothubs": "IoT Hub",
  "machinelearningservices/workspaces": "Machine learning workspace",
  "network/applicationsecuritygroups": "Application security group",
  "network/localnetworkgateways": "Local network gateway",
  "network/networkinterfaces": "Network interface",
  "network/publicipaddresses": "Public IP",
  "network/routetables": "Route table",
  "network/trafficmanagerprofiles": "Traffic manager profile",
  "network/virtualhubs": "Virtual hub",
  "network/virtualwans": "Virtual WAN",
  "search/searchservices": "Search service",
  "signalrservice/signalr": "SignalR",
  "signalrservice/webpubsub": "Web PubSub",
  "synapse/workspaces": "Synapse workspace",
  "web/serverfarms": "App Service plan",
};

/** What to call a type by Azure's name for it: `microsoft.sql/servers/databases` as "SQL servers databases". */
export const armProductName = (type: string): string => {
  const name = type.toLowerCase().replace(/^microsoft\./, "");
  if (ARM_PRODUCTS[name]) return ARM_PRODUCTS[name];
  const [provider = name, ...rest] = name.split("/");
  // `communication/communicationservices` says it once.
  const words = rest[0]?.startsWith(provider) ? rest : [provider, ...rest];
  return productName(words.join("_"));
};

/** What a resource is, by Azure's own name for its type and the `kind` it says it is. */
export const kindOfArm = (armType: string, armKind = ""): Kind => {
  const type = armType.toLowerCase();
  const found = ARM_TYPES.get(type);
  if (found) {
    const site = type === "microsoft.web/sites" ? armKind.toLowerCase() : "";
    const said = site.includes("workflowapp")
      ? "azure-logic-apps"
      : site.includes("functionapp")
        ? "azure-functions"
        : found;
    return {
      is: ARM_PLATFORMS[type.replace(/^microsoft\./, "")] ? "platform" : "object",
      type: said,
    };
  }
  const icon = ICONS.find(([pattern]) => pattern.test(type))?.[1];
  const isFitting = ARM_PLUMBING.test(type) || type.split("/").length > 2;
  const model = MODELLED.get(type);
  if (model) return { is: isFitting ? "plumbing" : "object", type: model };
  return {
    is: isFitting ? "plumbing" : "object",
    type: "rectangle",
    product: armProductName(type),
    ...(icon && { icon }),
  };
};
