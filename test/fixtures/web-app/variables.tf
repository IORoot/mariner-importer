variable "name" {
  type = string
}

variable "password" {
  type      = string
  default   = "hunter2"
  sensitive = true
}
