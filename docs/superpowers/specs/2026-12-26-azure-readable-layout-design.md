# A readable Azure diagram, with firewall rules

Status: ready-for-agent, designed 2026-12-26 from a throwaway preview

Changes how the live Azure import arranges a diagram, and adds security group and firewall rules to it. `2026-12-26-azure-live-import-design.md` still holds for everything not said here. Where the two disagree, this one wins: it replaces that spec's grid, its folding of VM parts, and its hiding of NSG Links. Terms are those of Mariner's `GLOSSARY.md` and the importer's own.

## Problem Statement

A diagram of a real subscription can't be read. A VM's disks stand far from it, its network interface and public IP aren't there at all, and unrelated things are bunched in grids. Security groups are shapes with nothing to say: no rules, and no sign of which machines they guard. Where Links are drawn end to end, dozens run side by side and none can be followed.

## Solution

The same two commands for the author, and a diagram that reads across. Each VM has a row: the rules that name it, the VM, then its network interface, public IP, disks and extensions. Each security group is a Platform holding its rules, with one grey trunk that forks to every VM it guards. Allow rules are green and deny rules red. Things that belong to nothing stand in rows, one row for each type.

## User Stories

### A machine and its parts

1. As a reader, I want each VM's network interface, public IP, disks and extensions drawn, so that I see the whole machine.
2. As a reader, I want a VM's parts in its row, so that I can tell whose they are without following a Link.
3. As a reader, I want one trunk from a VM with a short fork to each part, so that the Links don't run side by side.
4. As a reader, I want VMs in one column, one row each, so that I can compare them like a table.
5. As a reader, I want parts outside the subnet but close to it, so that the network still shows only what stands in it.
6. As a reader, I want the parts of other things, such as a gateway's public IP, a route table or a service plan, drawn with what they belong to, so that nothing is missing.

### Everything else

7. As a reader, I want things that are joined to nothing in rows, one for each type, so that all storage accounts, or all DNS zones, are seen together.
8. As a reader, I want room between things, so that I can see which Link goes where.
9. As a reader, I want monitoring and other fittings that belong to nothing counted rather than drawn, and drawn with `--all`.

### Security groups

10. As a reader, I want each security group to be a Platform holding its rules, so that I can see what it allows and denies.
11. As a reader, I want a group joined to every VM it guards, whether it is attached to the interface or to the subnet, so that the picture is true.
12. As a reader, I want those Links drawn as one trunk with a fork to each VM, never from VM to VM, so that machines don't look connected to each other.
13. As a reader, I want a rule that names a VM to stand in that VM's row, so that I can read across from rule to machine.
14. As a reader, I want an allow rule's Link green and a deny rule's red, and no other Link in those colours.
15. As a reader, I want an arrow to show whether a rule means traffic to a VM or from it.
16. As a reader, I want a rule that names several VMs shown in each of their rows, so that every Link stays short.
17. As a reader, I want rules that name no VM in one list, highest priority first, not in a grid.
18. As a reader, I want a security group to start level with the first rule that has a Link, so that it doesn't run past rows it has nothing to say about.
19. As a reader, I want each rule labelled with allow or deny, its ports, its direction, its priority and its name.
20. As a reader, I want a group that guards nothing still drawn with its rules, so that I can clear it up.

### Gateway, firewall and vault

21. As a reader, I want a web application firewall policy drawn as a Platform holding its rules and joined to its gateway.
22. As a reader, I want a gateway joined to the Key Vault that holds its certificates.

### Safety and keeping the diagram

23. As a security-minded user, I want rule addresses used to find the VM and left out of labels, so that the diagram doesn't list who may connect.
24. As a security-minded user, I want no certificate or secret read, only the names of the vaults.
25. As an operator, I want every command still to only read, with its two lines of comment.
26. As an author, I want an update to move nothing already there, so that my diagram stays familiar.
27. As an author with a diagram made before this change, I want to redraw it with `--force` to get the new arrangement.
28. As a user of a different subscription, I want all of this worked out from types and connections, never from names.

## Implementation Decisions

### What is asked for

- Four additions, all through `az graph query`: each security group's rules; a new command for web application firewall policies, with their custom rules, managed rule sets and gateways; the names of the vaults in an Application Gateway's certificate settings, picked out within the query; and each public IP's address.
- `waf` joins the short names `--types` takes.
- Result files now hold open ports and allowed addresses. The documentation says so.
- Results made before this change still import. They draw no rules, and the summary says which commands to run again.

### What is drawn

- A VM's network interfaces, public IPs, disks and extensions are drawn by default. So are route tables, availability sets, service plans and the public IPs of gateways and bastions. A Fitting that is no Part is still counted, and `--all` draws it.
- Rules are drawn by default, with no option to leave them out. The documentation warns that the diagram then shows open ports.
- A rule is a rectangle standing on its group. A security group stays `azure-nsg`; a firewall policy is `azure-firewall`. Azure's built-in default rules are left out.
- A VM's parts all fork from the VM, the public IP included, though Azure attaches it to the interface.

### Which rules get a Link

- A rule is matched to a VM by a single address, not a range: the VM's private or public address.
- The destination is what an inbound rule is about, and the arrow goes from the rule to the VM. A source that names a VM gives an arrow from the VM to the rule. Outbound rules are the same, the other way about.
- The guarded side of a rule only matches VMs that the group guards.
- The other side only matches VMs in a network those reach, their own or a peer. Two networks may use the same private addresses, and a wrong Link is worse than none.
- Ranges, service tags and application security groups give no Link.
- A firewall policy has one Link to its gateway, as all of its rules apply to it.

### Links and colours

- No rule Link carries Traffic (`traffic: none`), as moving arrows on a deny Link would look like traffic getting through. Each keeps its Head.
- NSG Links are drawn by default, grey. Permission and private DNS Links stay behind `--all-links`.
- Green is allow, red is deny. A VM's trunk to its parts is one colour. The certificate Link has its own.
- A shared trunk is Links that run over each other: each Link says which side it leaves and enters by, and the corners it passes (`from`, `to`, `via`). Mariner has no forked line, and this needs no change to it. Every Link on a trunk has the same colour.
- Each security group has its own trunk line, however many there are, so that two never share one.

### Arranging

- Everything is placed with `at`, worked out by the importer from the sizes Mariner gives. This replaces the grid. Platforms are sized by what stands on them, the deepest first.
- Within a resource group, from left to right: security groups and firewall policies, networks, then the parts of what stands in the networks. Rows of everything else go below, one for each type, types in alphabetical order.
- Subnets and the things in them are stacked, VMs first. A VM with many rules gets a taller row.
- The group with the most linked rules stands nearest the networks and starts level with its first linked rule. Other groups are level with what they guard. Each group's list of rules without Links starts at its top.
- A Part in another resource group from its owner stays in its own group, as near as it can be. So does a shared security group, whose Links to what it guards are then long.
- Only a new diagram is arranged. On an update, new things are placed by Mariner and their Links are left to Mariner. Diagrams with the old grid are still held in place.
- A rule or VM added by an update therefore isn't in its row. The summary of an update that adds things says that `--force` redraws the diagram, and loses what was changed by hand.

### In the code

- The infrastructure structure stays the seam. It gains what the diagram needs and no Azure words: what a Node is a part of, what a rule is about, and whether a Link allows, denies or only guards. The diagram side chooses colours, places and routes. The other import types leave these out.
- The arranging is Azure only, in place of the grid.

## Testing Decisions

- One seam, the one the live import already uses: the public library, a folder of results in and Mariner text out, then through Mariner's own `parse` for positions and line routes. Tests say what a reader would see: in the same row, standing on, nothing overlapping, a shared stretch of line, a colour, an arrow's direction. They don't check exact coordinates.
- Fixtures are invented. They must include what the preview's subscription doesn't have: a group attached to a subnet only, the same private address in two networks that aren't peered, rules using ranges and application security groups, parts in another resource group, five or more groups that guard VMs, and two groups with several linked rules each.
- Updates: a redrawn folder keeps every position; an added VM moves nothing.
- Results from before this change import without error.
- The existing command tests cover the new commands: only the two allowed, two lines of comment, values quoted.
- `pnpm samples` gives the same diagrams for the other import types.
- The author looks at the result from a real subscription.

This can't prove that a diagram is easy to read, or that a green Link means traffic gets through.

## Out of Scope

- Working out what traffic is really allowed, with priorities and a second group taken together.
- Links for rules that name ranges, service tags or application security groups. The first and last are the likely next step.
- Rows and rules for scale sets.
- Splitting a very tall column of VMs, and avoiding crossed lines between several groups with many linked rules.
- The Terraform import's layout.
- AWS and Google Cloud, and running or changing anything in Azure.

## Further Notes

The preview was tried on one subscription and no data from it is recorded here. It placed 354 Nodes and 198 Links with nothing overlapping.

### To prove first

1. That `via` is counted from the diagram's corner in the same units as positions. Confirmed with Mariner 0.5.4.
2. What Mariner's editor does to a shared trunk when the author moves something on it. Checked with `editSource` (0.5.4): corners stay put unless both ends of a Link move together. A moved Part takes only its fork; a moved VM leaves its trunk behind. Dragging a stretch reshapes only that one Link.
3. That public IP addresses come back from Resource Graph as asked. The command hasn't been run.
4. That rule names are legible at the spacing used. The preview was only looked at with labels blanked.
