variable "name" {
  type = string
}

variable "place" {
  type = map(string)
}

variable "subnet" {
  type = string
}

resource "azurerm_network_interface" "this" {
  name                = "nic-${var.name}"
  location            = var.place.location
  resource_group_name = var.place.resource_group_name

  ip_configuration {
    name                          = "internal"
    subnet_id                     = var.subnet
    private_ip_address_allocation = "Dynamic"
  }
}

resource "azurerm_linux_virtual_machine" "this" {
  name                  = var.name
  location              = var.place.location
  resource_group_name   = var.place.resource_group_name
  size                  = "Standard_D2s_v5"
  admin_username        = "worker"
  network_interface_ids = [azurerm_network_interface.this.id]
}
