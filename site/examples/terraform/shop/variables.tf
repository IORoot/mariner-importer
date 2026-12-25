variable "environment" {
  type = string
}

variable "workers" {
  type    = number
  default = 2
}

variable "database_password" {
  type      = string
  sensitive = true
}
