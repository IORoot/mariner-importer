terraform {
  backend "local" {}
}

provider "azurerm" {
  features {}
}

resource "azurerm_resource_group" "main" {
  name     = "rg-${var.name}"
  location = "uksouth"
}

module "network" {
  source              = "./modules/network"
  resource_group_name = azurerm_resource_group.main.name
  subnets = {
    apps = { prefix = "10.0.1.0/24" }
    data = { prefix = "10.0.2.0/24" }
  }
}

resource "azurerm_linux_web_app" "api" {
  name                      = "${var.name}-api"
  resource_group_name       = azurerm_resource_group.main.name
  location                  = azurerm_resource_group.main.location
  virtual_network_subnet_id = module.network.subnet_ids["apps"]
  app_settings = {
    VAULT = azurerm_key_vault.main.vault_uri
    MYSQL = azurerm_mysql_flexible_server.orders.fqdn
  }
  tags = { password = var.password }
}

resource "azurerm_key_vault" "main" {
  name                = "kv-${var.password}"
  resource_group_name = azurerm_resource_group.main.name
  location            = azurerm_resource_group.main.location
}

resource "azurerm_key_vault_secret" "password" {
  name         = "password"
  key_vault_id = azurerm_key_vault.main.id
  value        = var.password
}

resource "azurerm_mysql_flexible_server" "orders" {
  name                = "orders"
  resource_group_name = azurerm_resource_group.main.name
  location            = azurerm_resource_group.main.location
}

resource "azurerm_private_endpoint" "vault" {
  name                = "vault-endpoint"
  resource_group_name = azurerm_resource_group.main.name
  location            = azurerm_resource_group.main.location
  subnet_id           = module.network.subnet_ids["data"]
  private_service_connection {
    name                           = "vault"
    private_connection_resource_id = azurerm_key_vault.main.id
  }
}
