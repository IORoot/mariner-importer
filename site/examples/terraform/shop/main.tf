provider "azurerm" {
  features {}
}

locals {
  place = {
    location            = azurerm_resource_group.shop.location
    resource_group_name = azurerm_resource_group.shop.name
  }
}

resource "azurerm_resource_group" "shop" {
  name     = "rg-shop-${var.environment}"
  location = "uksouth"
}

# The network

resource "azurerm_virtual_network" "shop" {
  name                = "vnet-shop"
  location            = local.place.location
  resource_group_name = local.place.resource_group_name
  address_space       = ["10.0.0.0/16"]
}

resource "azurerm_subnet" "all" {
  for_each             = { web = "10.0.1.0/24", data = "10.0.2.0/24", workers = "10.0.3.0/24" }
  name                 = "snet-${each.key}"
  resource_group_name  = local.place.resource_group_name
  virtual_network_name = azurerm_virtual_network.shop.name
  address_prefixes     = [each.value]
}

resource "azurerm_network_security_group" "data" {
  name                = "nsg-data"
  location            = local.place.location
  resource_group_name = local.place.resource_group_name
}

resource "azurerm_subnet_network_security_group_association" "data" {
  subnet_id                 = azurerm_subnet.all["data"].id
  network_security_group_id = azurerm_network_security_group.data.id
}

resource "azurerm_private_dns_zone" "postgres" {
  name                = "shop.postgres.database.azure.com"
  resource_group_name = local.place.resource_group_name
}

resource "azurerm_private_dns_zone_virtual_network_link" "postgres" {
  name                  = "postgres"
  resource_group_name   = local.place.resource_group_name
  private_dns_zone_name = azurerm_private_dns_zone.postgres.name
  virtual_network_id    = azurerm_virtual_network.shop.id
}

# The shop

resource "azurerm_service_plan" "shop" {
  name                = "plan-shop"
  location            = local.place.location
  resource_group_name = local.place.resource_group_name
  os_type             = "Linux"
  sku_name            = "P1v3"
}

resource "azurerm_linux_web_app" "shop" {
  name                      = "app-shop-${var.environment}"
  location                  = local.place.location
  resource_group_name       = local.place.resource_group_name
  service_plan_id           = azurerm_service_plan.shop.id
  virtual_network_subnet_id = azurerm_subnet.all["web"].id

  app_settings = {
    DATABASE_HOST = azurerm_postgresql_flexible_server.orders.fqdn
    SEARCH_NAME   = azurerm_search_service.products.name
    IMAGES_URL    = azurerm_storage_account.images.primary_blob_endpoint
  }

  identity {
    type = "SystemAssigned"
  }

  site_config {}
}

resource "azurerm_postgresql_flexible_server" "orders" {
  name                   = "psql-orders-${var.environment}"
  location               = local.place.location
  resource_group_name    = local.place.resource_group_name
  delegated_subnet_id    = azurerm_subnet.all["data"].id
  private_dns_zone_id    = azurerm_private_dns_zone.postgres.id
  administrator_password = var.database_password
}

resource "azurerm_search_service" "products" {
  name                = "srch-products"
  location            = local.place.location
  resource_group_name = local.place.resource_group_name
  sku                 = "standard"
}

resource "azurerm_storage_account" "images" {
  name                     = "stshopimages"
  location                 = local.place.location
  resource_group_name      = local.place.resource_group_name
  account_tier             = "Standard"
  account_replication_type = "ZRS"
}

resource "azurerm_key_vault" "shop" {
  name                = "kv-shop-${var.environment}"
  location            = local.place.location
  resource_group_name = local.place.resource_group_name
  sku_name            = "standard"
  tenant_id           = "00000000-0000-0000-0000-000000000000"
}

resource "azurerm_role_assignment" "shop_reads_secrets" {
  scope                = azurerm_key_vault.shop.id
  role_definition_name = "Key Vault Secrets User"
  principal_id         = azurerm_linux_web_app.shop.identity[0].principal_id
}

module "worker" {
  source = "./modules/worker"
  count  = var.workers
  name   = "vm-worker-${count.index + 1}"
  place  = local.place
  subnet = azurerm_subnet.all["workers"].id
}
