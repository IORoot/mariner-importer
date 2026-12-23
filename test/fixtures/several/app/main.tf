provider "azurerm" {
  features {}
}

data "terraform_remote_state" "network" {
  backend = "azurerm"
  config = {
    storage_account_name = "tfstate"
    container_name       = "state"
    key                  = "network.tfstate"
  }
}

data "azurerm_container_registry" "images" {
  name                = "images"
  resource_group_name = "rg-net"
}

data "azurerm_key_vault" "shared" {
  name                = "shared"
  resource_group_name = "rg-elsewhere"
}

data "azurerm_key_vault" "unused" {
  name                = "unused"
  resource_group_name = "rg-elsewhere"
}

resource "azurerm_resource_group" "app" {
  name     = "rg-app"
  location = "uksouth"
}

resource "azurerm_kubernetes_cluster" "app" {
  name                = "app"
  resource_group_name = azurerm_resource_group.app.name
  location            = "uksouth"
  default_node_pool {
    name           = "default"
    vnet_subnet_id = data.terraform_remote_state.network.outputs.apps_subnet_id
  }
}

resource "azurerm_role_assignment" "pull" {
  scope                = data.azurerm_container_registry.images.id
  role_definition_name = "AcrPull"
  principal_id         = azurerm_kubernetes_cluster.app.kubelet_identity[0].object_id
}

resource "azurerm_role_assignment" "secrets" {
  scope                = data.azurerm_key_vault.shared.id
  role_definition_name = "Key Vault Secrets User"
  principal_id         = azurerm_kubernetes_cluster.app.kubelet_identity[0].object_id
}

resource "azurerm_key_vault" "own" {
  name                = "own"
  resource_group_name = azurerm_resource_group.app.name
  location            = "uksouth"

  access_policy {
    object_id          = azurerm_kubernetes_cluster.app.kubelet_identity[0].object_id
    secret_permissions = ["Get"]
  }
}

resource "azapi_resource" "ssh" {
  type      = "Microsoft.Compute/sshPublicKeys@2022-11-01"
  name      = "ssh"
  parent_id = azurerm_resource_group.app.id
  location  = "uksouth"
}
