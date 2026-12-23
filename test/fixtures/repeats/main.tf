variable "regions" {
  type = set(string)
}
variable "with_cache" {
  type = bool
}

resource "azurerm_resource_group" "main" {
  name     = "rg"
  location = "uksouth"
}

resource "azurerm_storage_account" "logs" {
  count               = 3
  name                = "logs${count.index}"
  resource_group_name = azurerm_resource_group.main.name
  location            = "uksouth"
}

resource "azurerm_servicebus_namespace" "regional" {
  for_each            = var.regions
  name                = "bus-${each.key}"
  resource_group_name = azurerm_resource_group.main.name
  location            = "uksouth"
}

resource "azurerm_redis_cache" "optional" {
  count               = var.with_cache ? 1 : 0
  name                = "cache"
  resource_group_name = azurerm_resource_group.main.name
  location            = "uksouth"
}

resource "azurerm_cosmosdb_account" "never" {
  count               = 0
  name                = "never"
  resource_group_name = azurerm_resource_group.main.name
  location            = "uksouth"
}
