terraform {
  backend "azurerm" {
    container_name = "state"
    key            = "network.tfstate"
  }
}

resource "azurerm_resource_group" "net" {
  name     = "rg-net"
  location = "uksouth"
}

resource "azurerm_virtual_network" "hub" {
  name                = "hub"
  resource_group_name = azurerm_resource_group.net.name
  location            = "uksouth"
  address_space       = ["10.0.0.0/16"]

  subnet {
    name             = "apps"
    address_prefixes = ["10.0.1.0/24"]
  }
}

resource "azurerm_container_registry" "images" {
  name                = "images"
  resource_group_name = azurerm_resource_group.net.name
  location            = "uksouth"
}

output "apps_subnet_id" {
  value = "${azurerm_virtual_network.hub.id}/subnets/apps"
}

resource "azurerm_subnet" "guarded" {
  for_each             = toset(["jobs", "tools"])
  name                 = each.key
  resource_group_name  = azurerm_resource_group.net.name
  virtual_network_name = azurerm_virtual_network.hub.name
  address_prefixes     = ["10.0.2.0/24"]
}

resource "azurerm_network_security_group" "guard" {
  name                = "guard"
  resource_group_name = azurerm_resource_group.net.name
  location            = "uksouth"
}

resource "azurerm_subnet_network_security_group_association" "guard" {
  for_each                  = azurerm_subnet.guarded
  subnet_id                 = each.value.id
  network_security_group_id = azurerm_network_security_group.guard.id
}

resource "azurerm_private_dns_zone" "vaults" {
  name                = "privatelink.vaultcore.azure.net"
  resource_group_name = azurerm_resource_group.net.name
}

resource "azurerm_private_dns_zone_virtual_network_link" "vaults" {
  name                  = "vaults"
  resource_group_name   = azurerm_resource_group.net.name
  private_dns_zone_name = azurerm_private_dns_zone.vaults.name
  virtual_network_id    = azurerm_virtual_network.hub.id
}
