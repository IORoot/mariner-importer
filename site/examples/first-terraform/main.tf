provider "azurerm" {
  features {}
}

resource "azurerm_resource_group" "shop" {
  name     = "rg-shop"
  location = "uksouth"
}

resource "azurerm_virtual_network" "shop" {
  name                = "vnet-shop"
  location            = azurerm_resource_group.shop.location
  resource_group_name = azurerm_resource_group.shop.name
  address_space       = ["10.0.0.0/16"]
}

resource "azurerm_subnet" "web" {
  name                 = "snet-web"
  resource_group_name  = azurerm_resource_group.shop.name
  virtual_network_name = azurerm_virtual_network.shop.name
  address_prefixes     = ["10.0.1.0/24"]
}

resource "azurerm_linux_web_app" "shop" {
  name                      = "app-shop"
  location                  = azurerm_resource_group.shop.location
  resource_group_name       = azurerm_resource_group.shop.name
  service_plan_id           = azurerm_service_plan.shop.id
  virtual_network_subnet_id = azurerm_subnet.web.id

  app_settings = {
    DATABASE_HOST = azurerm_postgresql_flexible_server.orders.fqdn
  }

  site_config {}
}

resource "azurerm_service_plan" "shop" {
  name                = "plan-shop"
  location            = azurerm_resource_group.shop.location
  resource_group_name = azurerm_resource_group.shop.name
  os_type             = "Linux"
  sku_name            = "P1v3"
}

resource "azurerm_postgresql_flexible_server" "orders" {
  name                = "psql-orders"
  location            = azurerm_resource_group.shop.location
  resource_group_name = azurerm_resource_group.shop.name
}
