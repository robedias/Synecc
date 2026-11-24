# Data sources and connector notes

Owned by `@DDIArchitect` and `@NetworkEngineer`. One section per vendor and method. Every mapping states the source field, the SyNECC field and how gaps are reported.

## Infoblox NIOS
- **CSV export (P1):** rows start with an object type (`network`, `networkcontainer`, `dhcprange`, `fixedaddress`, `hostrecord`, `authzone`, `arecord`, `cnamerecord`, `ptrrecord`, `mxrecord`, `srvrecord`, `txtrecord`, `view`, `networkview`, `member`...) and each type has its own `header-<type>` row. Sample: `WPP_Global_Export.xlsx` (sheets GroupM, GDDI, Kantar; Oct 2023).
- **WAPI (P3):** read-only user; objects `network`, `networkcontainer`, `range`, `fixedaddress`, `record:*`, `zone_auth`, `lease`.
- Network views and DNS views are part of every key.

## Microsoft DNS / DHCP / IPAM
- **IPAM export (P1):** 16 CSV files (subnets, address ranges, blocks, scopes, reservations, exclusions, IP addresses, forward and reverse zones, records, conditional forwarders, servers, access status). Sample: `IPAM_Export_20260421_103129`.
- **PowerShell (P3):** `Get-IpamSubnet`, `Get-IpamRange`, `Get-DhcpServerv4Scope`, `Get-DhcpServerv4Reservation`, `Get-DnsServerZone`, `Get-DnsServerResourceRecord`; parameters passed as typed arguments, never by string concatenation.
- Scopes and zones are per server; the server name is part of the key.

## Network devices (P4)
- SNMPv3 authPriv read-only; tables listed in the catalogue entry for M08.

Customer exports are never committed to the repository; fixtures are anonymized subsets.
