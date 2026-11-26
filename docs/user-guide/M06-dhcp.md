<!-- GENERATED:START (from synecc-catalog.json; do not edit inside) -->
# M06 DHCP

Scopes and ranges, reservations, exclusions and options across all DHCP platforms, with pool utilization.

*Phase P2 · Priority MVP*

## What you can do

- **DHCP overview and pool utilization** (Built): DHCP > Overview shows pools by utilization; click a pool for its addresses.
- **Reservations** (Built): DHCP > Fixed addresses and reservations. Search on the server by address, host name or MAC.
- **Options** (Built): DHCP > DHCP options. Filter by level, option code or site; the site detail shows the options of its scopes.
- **Failover and conflicts** (Built): DHCP > Servers and failover lists every DHCP and DNS server with its failover partner and state, ranges served and active leases.
- **Lease and client insight** (Built): DHCP > Leases. Search on the server by address, host name or MAC, and filter by state.

## Where the data comes from

- **IPAM**: Every range sits in a subnet.
- **Network asset inventory**: Reservations and leases identify devices by MAC.

## Before you start

- IPAM subnets (M05.2)

## Terms

DORA exchange, Scopes, ranges and superscopes, Reservations vs fixed addresses, Exclusions, DHCP options, Failover.
<!-- GENERATED:END -->

## How-to

### Scopes and ranges (M06.1)

**DDI Operations > DHCP > Scopes and ranges** lists every DHCP pool, exclusion and reserved range with size, addresses in use and findings.

### Fixed addresses and reservations (M06.2)

**DHCP > Fixed addresses and reservations** lists every fixed address, host address and DHCP reservation, with MAC, DNS names, subnet and site. Search on the server by address prefix, host name or MAC.

### DHCP options (M06.3)

1. Open **DHCP > DHCP options**. Each row is one option as set on the platform: **Level** (server, client class, network, range or fixed address), **Set on**, option **code**, name, **value**, vendor or user class, and the **site** of the scope.
2. Filter Level = Network and Option = 3 to review default gateways; **DHCP router outside its subnet** flags a router address that is not inside the scope's subnet.
3. Open a site (IPAM > Sites and locations) to see only the options of that site's scopes. Server and class options apply everywhere and are not tied to one site.

### Leases (M06.5)

1. Open **DHCP > Leases**, search by address prefix, host name or MAC and filter by state (active, expired...).
2. Each lease shows its subnet, range and site. **Lease on a reserved address** (critical) means an active lease for another MAC on an address that is fixed or reserved for a different device.

### Where the data comes from

- Infoblox NIOS: options of networks, ranges and fixed addresses, and the `lease` object (WAPI, read-only).
- Infoblox Universal DDI: options of subnets and ranges (`dhcp_options`, named through `dhcp/option_code`). Leases are added after the endpoint is confirmed on a real tenant.
- Microsoft DHCP: the collector reads `Get-DhcpServerv4OptionValue` (server, scope and reservation) and `Get-DhcpServerv4Lease` and writes `IPAM_DhcpOptionValues_*.csv` and `IPAM_DhcpLeasesV4_*.csv`.

### Report

**Overview > Reports > DHCP scopes, options and leases** downloads ranges with active leases, every option and every fixed address and reservation by site.

### Servers and failover (M06.4)

**DHCP > Servers and failover** lists every DHCP and DNS server with its failover relationship (partner, mode, state), the DHCP ranges it serves and its active leases. A failover that is not in normal state (for example partner down or communication interrupted) is a critical finding.

### More DHCP checks

- **DHCP range full / above warning threshold**: addresses recorded in the range plus active leases, against the company thresholds.
- **DHCP option differs from the server**: a scope or range sets DNS servers (6), domain name (15), NTP (42), WINS (44) or TFTP (66) to a different value than the server.
