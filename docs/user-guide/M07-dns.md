<!-- GENERATED:START (from synecc-catalog.json; do not edit inside) -->
# M07 DNS

Zones, views and records across all DNS platforms, with zone health and record hygiene.

*Phase P2 · Priority MVP*

## What you can do

- **Zones and zone health** (Specified): DNS > Zones lists zones with a health score; open one to see which checks failed.
- **Record explorer** (Specified): DNS > Records. Filter by type; one name can hold several records.
- **Record lifecycle** (Specified): DNS > Cleanup lists records that point nowhere, worst first.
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

_To be written when the module is built._
