<!-- GENERATED:START (from synecc-catalog.json; do not edit inside) -->
# M08 Network discovery

Finds switches, routers and their neighbours by polling them, read-only, and fills the asset inventory and topology.

*Phase P4 · Priority Later*

## What you can do

- **Discovery engine** (Not started): Discovery > Jobs. Give one seed switch or router and the allowed ranges; the job follows neighbours and stops at the fence.
- **Discovery rules and classification** (Not started): Rules turn raw device data into type, site and role.
- **Correlation with DDI** (Not started): Shows which discovered devices have no DNS name or reservation, and the reverse.

## Where the data comes from

- **Switches and routers**: SNMPv3 GET/WALK of standard MIBs, optional ICMP reachability; never writes.
- **Secrets vault**: SNMPv3 credentials per customer from the vault.
- **Network asset inventory**: Creates and updates devices and interfaces.
- **Topology and network explorer**: Neighbour tables become topology links.

## Before you start

- Customer authorization to poll devices
- Read-only SNMPv3 users on devices
- Network path from a collector to device management IPs
- Scope fences (allowed ranges) per customer

## Terms

Seed-based crawl (breadth-first), LLDP and CDP neighbours, ARP (IP to MAC) and bridge forwarding tables (MAC to port), Routing and interface tables, OUI vendor lookup, Rate limiting and scope fences.
<!-- GENERATED:END -->

## How-to

_To be written when the module is built._
