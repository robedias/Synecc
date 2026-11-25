<!-- GENERATED:START (from synecc-catalog.json; do not edit inside) -->
# M05 IPAM

Every IPv4 and IPv6 block, subnet and address per customer, with hierarchy, utilization and conflicts.

*Phase P2 · Priority MVP*

## What you can do

- **IPAM dashboard** (Specified): IPAM > Dashboard shows the customer's whole address space and where it is running out.
- **Subnet tree and detail** (Specified): Expand the tree to a subnet. The heatmap shows each address: free, reserved, fixed, leased or conflict.
- **Address inventory** (Specified): IPAM > Addresses lists every known address with its source, device and DNS name.
- **Overlaps and conflicts** (Specified): IPAM > Conflicts lists overlaps and duplicate assignments, worst first.
- **Reclamation** (Not started): Lists addresses with no sign of use for N days, as candidates to free.
- **IPv6 and VLAN views** (Not started): IPv6 view groups prefixes by site and shows which subnets are dual-stack.
- **Network-to-endpoint correlation** (Specified): Open a subnet and choose the Endpoints tab to see every address with its DNS names and CMDB item side by side. Mismatches are flagged in the Findings column.

## Where the data comes from

- **DHCP**: Ranges and reservations inside a subnet feed its utilization.
- **DNS**: PTR and A records link names to addresses.
- **Network asset inventory**: Addresses link to devices by MAC and hostname.
- **Network planning and architecture**: Free space feeds the planner.
- **DNS**: Each IP is joined to its A/AAAA and PTR records; mismatches become findings.
- **Data integration and connectors**: CMDB items arrive through the CMDB connector (M04.6) and join on IP address.

## Before you start

- Importers (M04.2, M04.3)
- cidr/inet utilities package

## Terms

Address utilization, CIDR and VLSM, Correlation by IP address, Forward/reverse DNS consistency, IPv6 /48-/64 planning, Overlap and conflict detection, RFC 1918 private space, Supernet and subnet hierarchy.
<!-- GENERATED:END -->

## How-to

_To be written when the module is built._
