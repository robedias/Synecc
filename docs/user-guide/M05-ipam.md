<!-- GENERATED:START (from synecc-catalog.json; do not edit inside) -->
# M05 IPAM

Every IPv4 and IPv6 block, subnet and address per customer, with hierarchy, utilization and conflicts.

*Phase P2 · Priority MVP*

## What you can do

- **IPAM dashboard** (Built): IPAM > Dashboard shows the customer's whole address space and where it is running out.
- **Subnet tree and detail** (Built): Expand the tree to a subnet. The heatmap shows each address: free, reserved, fixed, leased or conflict.
- **Address inventory** (Built): Open DDI Operations > IPAM > IP addresses. One row per address across every platform: IPAM or DHCP record, MAC, DNS names both ways, owning device, subnet and findings. The search box above the grid searches all addresses on the server (address prefix, host name or MAC).
- **Overlaps and conflicts** (Built): Open DDI Operations > IPAM > Overlaps and conflicts (or Overview > Issues and conflicts for every check). Each finding names the object, the problem and the platforms involved. The Subnets list shows each subnet's health and utilisation.
- **Reclamation** (Built): Lists addresses with no sign of use for N days, as candidates to free.
- **IPv6 and VLAN views** (Built): IPAM > VLANs and IPAM > IPv6 prefixes.
- **Network-to-endpoint correlation** (Built): Open a subnet and choose the Endpoints tab to see every address with its DNS names and CMDB item side by side. Mismatches are flagged in the Findings column.
- **Network attributes** (Built): IPAM > Subnets: open a subnet and read Location and attributes. Levels missing on the network come from the closest container above it.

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

### See every endpoint in a subnet (M05.7)

1. Sign in, pick the customer in the top bar and open **DDI Operations > IPAM > Subnets**.
2. Open a subnet (eye icon or double-click). The drawer shows the subnet details and, below them, **Endpoints**: every address SyNECC knows in that subnet.
3. Each row joins what the platforms say about the address: IPAM record or DHCP reservation, MAC address, DNS names (A/AAAA and PTR) and, once the CMDB connector is configured, the CMDB item.
4. The **Findings** column flags inconsistencies. Hover a finding for the full sentence:
   - **No PTR**: the name resolves to the address, but the address has no reverse (PTR) record.
   - **PTR without A**: the reverse record names a host that does not resolve.
   - **A/PTR mismatch**: the reverse record names a host that resolves to a different address.
   - **Not in IPAM**: the address is in use (DNS, lease) but has no IPAM record or DHCP reservation.
   - **Outside subnets**: the address is in no subnet known to SyNECC (shown in reports, not inside a subnet).
5. Tick **Only with findings** to see just the addresses to fix.

Without a DNS grant for the customer, DNS names and DNS checks are hidden and the drawer says so.

### Load data (operators)

Imports run outside the web app with the operator commands (see the README):

- `pnpm run import:dry-run infoblox <file.csv>` or `... microsoft <export folder>`: parse an export and print counts only; nothing is written.
- `pnpm run import:load <customer code> synthetic|microsoft|infoblox ...`: load a snapshot into one customer. A new load of the same source replaces the previous one. Dev environments accept synthetic data only.

### Find conflicts and overlaps (M05.4)

1. Open **DDI Operations > IPAM > Overlaps and conflicts**. The cards at the top count each kind of problem; the list below has one row per finding with its severity, the object (subnet, address or record), the detail and the platforms involved.
2. **Overview > Issues and conflicts** shows every check, including DHCP and DNS ones. **Overview > Executive dashboard** charts them; click a bar to open the list.
3. In **Subnets**, the **Health** column (OK, Info, Warning, Critical), **Utilisation** and **Findings** columns show which subnets need attention. Filter Health = Critical to start with IP conflicts.

Checks run after every import: IP conflict (same address, different MACs), subnet defined in several platforms, network inside another network, MAC on several addresses, subnet 90% full, unused subnet, DHCP range crossing its subnet, overlapping DHCP ranges, fixed address inside a DHCP pool, A/AAAA without PTR, DNS record outside every subnet, CNAME to a missing name, empty zone, public zone without DNSSEC, IPv6 subnet without AAAA records.

### Network attributes and location (M05.8)

Open a subnet in **IPAM > Subnets**: the drawer shows **Location and attributes**, with the region, country, state, city, site, building and address of the network (own or inherited from the container above) and every attribute the platform sent (Infoblox extensible attributes, Universal DDI tags, Microsoft IPAM custom fields). The **Site** column of the list is the correlated site; the hidden columns **Location** and **Building** can be shown with Column filters or used in Advanced filters.

### Work on findings: acknowledge, accept a risk (M05.4)

1. Open a finding in **Overview > Issues and conflicts** (or any findings list). The drawer shows its **Status**, first-seen and last-seen times.
2. Operators of the module (role operator or customer admin) can **Acknowledge** it, **Reopen** it, or **Accept the risk** with a reason and an expiry date (at most one year).
3. An accepted risk survives imports and no longer raises alerts; when it expires the finding reopens. Viewers see the status but cannot change it.
4. A finding that disappears after an import moves to the history; the same problem coming back later is a new finding.

### Utilisation thresholds (M05.1)

Each company has a warning and a critical threshold (default 80% and 95%), set by administrators in **Governance > Customers**. Subnets and DHCP ranges at or above the warning are **above warning threshold**; at or above the critical one they are **full** (critical). The executive dashboard shows the daily trend of IPv4 space in use.

### VLANs and IPv6 (M05.6)

- **IPAM > VLANs** lists every VLAN per site with its networks, whether it is IPv4 only, IPv6 only or dual stack, and how many interfaces and devices carry it. Open one to see its subnets and ports.
- **IPAM > IPv6 prefixes** shows the IPv6 plan as a hierarchy, with the prefix each one sits in, its addresses and AAAA records, and the IPv4 network of the same VLAN and site.
