/** What each Azure resource is in Mariner. Anything not named here is judged by its shape: see `kindOf`. */
import type { Resource } from "../resource.ts";

export interface Kind {
  readonly is: "platform" | "object" | "plumbing";
  /** The Mariner Entity type. */
  readonly type: string;
  /** What to call it when Mariner has no type for it. */
  readonly product?: string;
  readonly icon?: string;
}

const PLATFORMS: Readonly<Record<string, string>> = {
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

const TYPES: ReadonlyMap<string, string> = new Map(
  Object.entries(OBJECTS).flatMap(([type, names]) =>
    names.split(" ").map((name) => [`azurerm_${name}`, `azure-${type}`] as const),
  ),
);

/** Top-level resources that are settings or fittings, not something to draw. */
const PLUMBING =
  /^azurerm_(network_interface|public_ip|public_ip_prefix|route_table|ip_group|user_assigned_identity|service_plan|app_service_plan|firewall_policy|web_application_firewall_policy|availability_set|proximity_placement_group|disk_encryption_set|snapshot|image|shared_image.*|ssh_public_key|network_watcher.*|network_ddos_protection_plan|application_security_group|dev_test_global_vm_shutdown_schedule|maintenance_.*|monitor_.*|log_analytics_.*|portal_dashboard|dashboard|capacity_reservation.*|dedicated_host.*|cdn_frontdoor_.*|databricks_access_connector|resource_group_.*|virtual_machine_.*|automation_.+|private_link_service|application_insights_.*|.*_(association|connection|rule|link|certificate|extension|policy|slot|node_pool|run_command))$/;

/** Drawn as plain shapes even though they don't look like top-level resources. */
const PLAIN = /^azurerm_(local_network_gateway|traffic_manager_profile|virtual_hub|virtual_wan|cdn_profile)$/;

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
  const said = words.map((word) => SPELLINGS[word] ?? word).join(" ");
  return said.charAt(0).toUpperCase() + said.slice(1);
};

/** What the `type` of an `azapi_resource` is called by the main provider. */
const ARM_TYPES: Readonly<Record<string, string>> = {
  "microsoft.resources/resourcegroups": "azurerm_resource_group",
  "microsoft.network/virtualnetworks": "azurerm_virtual_network",
  "microsoft.network/virtualnetworks/subnets": "azurerm_subnet",
  "microsoft.network/networksecuritygroups": "azurerm_network_security_group",
  "microsoft.network/privateendpoints": "azurerm_private_endpoint",
  "microsoft.network/privatednszones": "azurerm_private_dns_zone",
  "microsoft.network/applicationgateways": "azurerm_application_gateway",
  "microsoft.containerservice/managedclusters": "azurerm_kubernetes_cluster",
  "microsoft.app/containerapps": "azurerm_container_app",
  "microsoft.app/managedenvironments": "azurerm_container_app_environment",
  "microsoft.containerregistry/registries": "azurerm_container_registry",
  "microsoft.keyvault/vaults": "azurerm_key_vault",
  "microsoft.storage/storageaccounts": "azurerm_storage_account",
  "microsoft.web/sites": "azurerm_linux_web_app",
  "microsoft.sql/servers": "azurerm_mssql_server",
  "microsoft.documentdb/databaseaccounts": "azurerm_cosmosdb_account",
  "microsoft.cognitiveservices/accounts": "azurerm_cognitive_account",
  "microsoft.operationalinsights/workspaces": "azurerm_log_analytics_workspace",
  "microsoft.insights/components": "azurerm_application_insights",
  "microsoft.servicebus/namespaces": "azurerm_servicebus_namespace",
  "microsoft.eventhub/namespaces": "azurerm_eventhub_namespace",
  "microsoft.compute/virtualmachines": "azurerm_linux_virtual_machine",
  "microsoft.compute/sshpublickeys": "azurerm_ssh_public_key",
  "microsoft.managedidentity/userassignedidentities": "azurerm_user_assigned_identity",
};

/** What an Azure Verified Module makes, by the middle of its name: `avm-res-keyvault-vault`. */
const VERIFIED_MODULES: Readonly<Record<string, string>> = {
  "apimanagement-service": "api_management",
  "app-containerapp": "container_app",
  "app-managedenvironment": "container_app_environment",
  "cache-redis": "redis_cache",
  "cdn-profile": "cdn_frontdoor_profile",
  "cognitiveservices-account": "cognitive_account",
  "compute-virtualmachine": "linux_virtual_machine",
  "compute-virtualmachinescaleset": "linux_virtual_machine_scale_set",
  "containerregistry-registry": "container_registry",
  "containerservice-managedcluster": "kubernetes_cluster",
  "dbformysql-flexibleserver": "mysql_flexible_server",
  "dbforpostgresql-flexibleserver": "postgresql_flexible_server",
  "documentdb-databaseaccount": "cosmosdb_account",
  "eventhub-namespace": "eventhub_namespace",
  "insights-component": "application_insights",
  "keyvault-vault": "key_vault",
  "machinelearningservices-workspace": "machine_learning_workspace",
  "managedidentity-userassignedidentity": "user_assigned_identity",
  "network-applicationgateway": "application_gateway",
  "network-azurefirewall": "firewall",
  "network-bastionhost": "bastion_host",
  "network-dnszone": "dns_zone",
  "network-firewallpolicy": "firewall_policy",
  "network-loadbalancer": "lb",
  "network-natgateway": "nat_gateway",
  "network-networksecuritygroup": "network_security_group",
  "network-privatednszone": "private_dns_zone",
  "network-privateendpoint": "private_endpoint",
  "network-publicipaddress": "public_ip",
  "network-routetable": "route_table",
  "network-virtualnetwork": "virtual_network",
  "network-virtualnetwork/subnet": "subnet",
  "network-virtualnetwork/peering": "virtual_network_peering",
  "operationalinsights-workspace": "log_analytics_workspace",
  "resources-resourcegroup": "resource_group",
  "servicebus-namespace": "servicebus_namespace",
  "sql-server": "mssql_server",
  "storage-storageaccount": "storage_account",
  "web-serverfarm": "service_plan",
  "web-site": "linux_web_app",
};

export const verifiedModuleType = (source: string): string | undefined => {
  const match = /^(?:registry\.terraform\.io\/)?Azure\/avm-res-([a-z0-9-]+)\/azurerm(?:\/\/modules\/(\w+))?$/i.exec(
    source,
  );
  if (!match) return undefined;
  const type = VERIFIED_MODULES[`${match[1]!.toLowerCase()}${match[2] ? `/${match[2].toLowerCase()}` : ""}`];
  // A part of one, such as its rules, is never a thing of its own.
  return type ? `azurerm_${type}` : match[2] ? "azurerm_module_part_rule" : undefined;
};

/** The main provider's name for a resource's type, whichever provider it is written for. */
export const azureType = (resource: Resource): string => {
  if (resource.type !== "azapi_resource") return resource.type;
  const said = resource.attribute("type")?.data;
  if (typeof said !== "string") return resource.type;
  const arm = said.split("@")[0]!;
  return (
    ARM_TYPES[arm.toLowerCase()] ??
    `azapi_${arm
      .split("/")
      .at(-1)!
      .replace(/(?<=[a-z])(?=[A-Z])/g, "_")
      .toLowerCase()}`
  );
};

/** Later names for the same thing in Azure. */
const RENAMED: Readonly<Record<string, string>> = {
  azurerm_app_service: "azurerm_web_app",
  azurerm_static_site: "azurerm_static_web_app",
  azurerm_sql_server: "azurerm_mssql_server",
  azurerm_ai_services: "azurerm_cognitive_account",
};

/** Alike for types that are one thing in Azure, as a `data` block may look a resource up by another of them. */
export const lookupType = (type: string): string => {
  const plainest = type.replace(/_(linux|windows|orchestrated)_/, "_").replace(/_flex_consumption$/, "");
  return RENAMED[plainest] ?? plainest;
};

const plain = (type: string): Kind => {
  const icon = ICONS.find(([pattern]) => pattern.test(type))?.[1];
  return { is: "object", type: "rectangle", product: productName(type), ...(icon && { icon }) };
};

const HAS_PLACE = ["resource_group_name", "resource_group_id", "location", "parent_id"];

export const kindOf = (resource: Resource, all = false): Kind => {
  const type = azureType(resource);
  if (PLATFORMS[type]) return { is: "platform", type: PLATFORMS[type] };
  const drawn = TYPES.get(type);
  if (drawn) return { is: "object", type: drawn };

  const names = Object.keys(resource.body);
  // A remote module that isn't on disk: helpers for names and regions are given nowhere to put anything.
  if (type === "module") {
    const isPlaced = names.some((name) => HAS_PLACE.includes(name) || /(^|_)(vnet|subnet|network)\w*_ids?$/.test(name));
    return isPlaced ? { ...plain(type), product: "Module" } : { is: "plumbing", type: "rectangle", product: "Module" };
  }
  // Azure puts each thing that stands by itself in a resource group and a location.
  const stands = names.includes("location") && (names.includes("resource_group_name") || names.includes("parent_id"));
  const isAzure = /^(azurerm|azapi)_/.test(type);
  if (isAzure && resource.mode === "resource" && !PLUMBING.test(type) && (stands || PLAIN.test(type)))
    return plain(type);
  return { ...plain(type), is: all && isAzure && resource.mode === "resource" ? "object" : "plumbing" };
};
