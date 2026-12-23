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
  name                      = "${var.name}-api-v2"
  resource_group_name       = azurerm_resource_group.main.name
  location                  = azurerm_resource_group.main.location
  virtual_network_subnet_id = module.network.subnet_ids["apps"]
  app_settings = {
    VAULT = azurerm_key_vault.vault.vault_uri
    CACHE = azurerm_redis_cache.sessions.hostname
  }
  tags = { password = var.password }
}

resource "azurerm_key_vault" "vault" {
  name                = "kv-${var.password}"
  resource_group_name = azurerm_resource_group.main.name
  location            = azurerm_resource_group.main.location
}

resource "azurerm_key_vault_secret" "password" {
  name         = "password"
  key_vault_id = azurerm_key_vault.vault.id
  value        = var.password
}

resource "azurerm_private_endpoint" "vault" {
  name                = "vault-endpoint"
  resource_group_name = azurerm_resource_group.main.name
  location            = azurerm_resource_group.main.location
  subnet_id           = module.network.subnet_ids["data"]
  private_service_connection {
    name                           = "vault"
    private_connection_resource_id = azurerm_key_vault.vault.id
  }
}

moved {
  from = azurerm_key_vault.main
  to   = azurerm_key_vault.vault
}

resource "azurerm_redis_cache" "sessions" {
  name                = "sessions"
  resource_group_name = azurerm_resource_group.main.name
  location            = azurerm_resource_group.main.location
}
