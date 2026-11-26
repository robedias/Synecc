<!-- GENERATED:START (from synecc-catalog.json; do not edit inside) -->
# M07 DNS

Zones, views and records across all DNS platforms, with zone health and record hygiene.

*Phase P2 · Priority MVP*

## What you can do

- **Zones and zone health** (Built): DNS > Zones lists zones with a health score; open one to see which checks failed.
- **Record explorer** (Built): DNS > Records. Filter by type; one name can hold several records.
- **Record lifecycle** (Built): DNS > Cleanup lists records that point nowhere, worst first.
- **Propagation and DNSSEC** (Not started): Needs live queries to authoritative servers (P5).
- **Query analytics** (Not started): Needs query logs or resolver metrics; not available from exports.

## Where the data comes from

- **IPAM**: A/AAAA and PTR records are matched to addresses.
- **Network asset inventory**: Host names link records to devices.

## Before you start

- Importers (M04.2, M04.3)

## Terms

Zones, delegation and views (split horizon), SOA and NS, Forward and reverse zones, TTL, Stale and orphan records, DNSSEC chain of trust.
<!-- GENERATED:END -->

## How-to

### Stale records and zone details (M07.1, M07.3)

- **Stale DNS record** (info): a dynamic record whose aging timestamp is older than the zone's no-refresh plus refresh intervals (Microsoft default 7 + 7 days), or a record not queried for a year (Infoblox last queried).
- Zones keep their SOA serial, primary and secondary servers, dynamic update setting, Active Directory integration and aging intervals; records keep TTL in seconds, aging timestamp, dynamic flag and MX/SRV priority, weight and port.
