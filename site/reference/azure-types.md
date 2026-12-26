# Azure types

Which Mariner type each Azure resource is drawn as. [What is drawn](/importers/terraform#drawn) says how the rest are treated. [Live Azure](/importers/azure#drawn) is drawn with the same types, found by Azure's own names for them.

## Resources

<!--@include: ../examples/out/azure-types.md-->

A Terraform resource that isn't in this table is drawn as a [plain shape](/learn/what-is-drawn#plain-shapes) if it has both a location and a resource group. If not, it is [plumbing](/learn/what-is-drawn#plumbing).

Some resources have both and are still plumbing, because they only serve something else. Network interfaces, public IP addresses, route tables, managed identities, service plans and policies are some of them. The summary counts them, and [`--all`](/importers/terraform#all) draws them.

## Verified modules {#verified-modules}

An [Azure Verified Module](https://azure.github.io/Azure-Verified-Modules/) that isn't on disk is drawn as the main thing it makes. These are known:

<!--@include: ../examples/out/azure-modules.md-->
