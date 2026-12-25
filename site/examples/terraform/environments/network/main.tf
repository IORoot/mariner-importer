terraform {
  backend "azurerm" {
    storage_account_name = "stterraform"
    container_name       = "state"
    key                  = "network.tfstate"
  }
}

provider "azurerm" {
  features {}
}

resource "azurerm_resource_group" "network" {
  name     = "rg-network"
  location = "uksouth"
}

resource "azurerm_virtual_network" "shared" {
  name                = "vnet-shared"
  location            = azurerm_resource_group.network.location
  resource_group_name = azurerm_resource_group.network.name
  address_space       = ["10.0.0.0/16"]
}

resource "azurerm_firewall" "shared" {
  name                = "afw-shared"
  location            = azurerm_resource_group.network.location
  resource_group_name = azurerm_resource_group.network.name
  sku_name            = "AZFW_VNet"
  sku_tier            = "Standard"
}

output "network_id" {
  value = azurerm_virtual_network.shared.id
}
