terraform {
  backend "azurerm" {
    storage_account_name = "stterraform"
    container_name       = "state"
    key                  = "shop.tfstate"
  }
}

provider "azurerm" {
  features {}
}

data "terraform_remote_state" "network" {
  backend = "azurerm"
  config = {
    storage_account_name = "stterraform"
    container_name       = "state"
    key                  = "network.tfstate"
  }
}

resource "azurerm_resource_group" "shop" {
  name     = "rg-shop"
  location = "uksouth"
}

resource "azurerm_virtual_network" "shop" {
  name                = "vnet-shop"
  location            = azurerm_resource_group.shop.location
  resource_group_name = azurerm_resource_group.shop.name
  address_space       = ["10.1.0.0/16"]
}

resource "azurerm_virtual_network_peering" "to_shared" {
  name                      = "to-shared"
  resource_group_name       = azurerm_resource_group.shop.name
  virtual_network_name      = azurerm_virtual_network.shop.name
  remote_virtual_network_id = data.terraform_remote_state.network.outputs.network_id
}
