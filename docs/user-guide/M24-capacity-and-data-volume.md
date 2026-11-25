<!-- GENERATED:START (from synecc-catalog.json; do not edit inside) -->
# M24 Capacity and data volume

Shows how much data SyNECC manages: every table with its object and record count, and a consolidated report of managed objects per company for network engineers and administrators.

*Phase P1 · Priority MVP*

## What you can do

- **Data model and table inventory** (Built): Open the Build Panel, tab Capacity, to see every table, the object it stores and how many records it holds.
- **Managed data per company** (Built): Open Administration > Capacity and data volume. Each row is one company; use Export for a CSV. You only see companies and modules you are granted.
- **Growth, thresholds and licence counting** (Specified): Planned: trends and thresholds for managed data per company.

## Where the data comes from

- **Administration and settings**: Administration menu entry 'Capacity and data volume' for network engineers and administrators.
- **Documentation and help**: The Build Panel 'Capacity' tab lists every table, its module, object and record count from the latest snapshot.
- **Reports and compliance**: The per-company report exports to CSV now, Word and HTML with the report engine.

## Before you start

- Inventory tables (M04, done)
- Governance grants (M03, done)

## Terms

Capacity planning, Data volume per tenant, Licence object counting (Infoblox managed objects), Storage growth, Row-level security on aggregates.
<!-- GENERATED:END -->

## How-to

### Managed data per company (network engineers, administrators)

1. Open **Administration > Operations > Capacity and data volume** (or press Ctrl+K and type `capacity`).
2. The cards at the top give the totals: companies, subnets, IP addresses, DNS records, DHCP ranges and managed objects.
3. The grid has one row per company: IPv4 and IPv6 subnets, containers, addresses, reservations, MACs, DHCP ranges and exclusions, DNS records by type, zones, sources, import runs, customer staff and grants. Sort, filter and **Export** to CSV like any other list.
4. You only see companies you are granted, and only the counts of modules you are granted; a dash means no grant. Administrators see every company.

### Tables and record counts (administrators)

Below the company grid, **Tables and record counts** lists every database table with the module and object it stores, its exact record count and size. The Build Panel has the same view in its **Capacity** tab (refresh it with `pnpm run capacity:snapshot`).

### Load the demo dataset (Dev only)

`pnpm run db:seed-demo` loads 8 fictional companies, each fed by Infoblox and Microsoft, with about 830,000 records and every network issue SyNECC detects injected on purpose. `--scale 0.5` makes it smaller, `--scale 2` larger.