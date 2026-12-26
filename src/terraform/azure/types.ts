/**
 * What each Terraform resource is in Mariner, by the tables both Azure imports share. Anything they don't name
 * is judged by its shape: see `kindOf`.
 */
import { type Kind, PLAIN, PLATFORMS, PLUMBING, plain, productName, TYPES } from "../../azure/types.ts";
import type { Resource } from "../resource.ts";

export { type Kind, productName };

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
