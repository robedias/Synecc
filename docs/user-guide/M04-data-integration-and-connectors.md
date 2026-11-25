<!-- GENERATED:START (from synecc-catalog.json; do not edit inside) -->
# M04 Data integration and connectors

Brings data from every DDI and network platform into one normalized, versioned model, read-only.

*Phase P1 · Priority MVP*

## What you can do

- **Connector framework** (Specified): Admin > Connectors. Each connector shows its last run, rows read, rows rejected and why.
- **Infoblox importer** (Specified): Upload an Infoblox CSV export in Admin > Imports, or schedule the WAPI connector.
- **Microsoft importer** (Specified): Upload the Microsoft IPAM export folder (zip) in Admin > Imports.
- **Snapshots and change detection** (Specified): Every import creates a snapshot. Audit > Changes lists what changed since the previous one.
- **Credentials** (Specified): Credentials are stored in the vault; SyNECC shows only who set them and when.
- **CMDB connector (read-only)** (Specified): Add a CMDB source in Administration > Connectors. Its items appear in the Endpoints tab of every subnet.
- **Infoblox Universal DDI (CSP) connector** (Specified): Admin > Connectors > Infoblox Universal DDI. Paste a read-only API key from the CSP portal; SyNECC reads IP spaces, subnets, ranges, zones and records.

## Where the data comes from

- **Infoblox NIOS**: CSV export import (P1), WAPI v2.x read-only polling (P3).
- **Microsoft IPAM**: IPAM PowerShell export CSV (P1), PowerShell remoting read-only (P3).
- **Microsoft DNS**: Via the IPAM export or Get-DnsServer* cmdlets.
- **Microsoft DHCP**: Via the IPAM export or Get-DhcpServer* cmdlets.
- **BlueCat Address Manager**: Address Manager REST API (P5).
- **BIND**: Zone files or AXFR from an allowed host (P5).
- **Azure DNS / Route 53**: Azure DNS and Route 53 APIs (P5).
- **ServiceNow CMDB**: CMDB Table API read (P5).
- **Secrets vault**: Connector credentials are read from the secrets vault at run time.
- **Infoblox Universal DDI (CSP)**: Universal DDI REST API on the Infoblox Cloud Services Portal (csp.infoblox.com, /api/ddi/v1/..., 'Authorization: Token' API key, Swagger/OpenAPI specs), read-only (MVP).

## Before you start

- Governance (customers exist)
- Anonymized fixtures from the WPP Infoblox and Microsoft exports
- Data path decision (open question)

## Terms

ETL and ELT, Idempotent import, Snapshots and change data capture, Data normalization, Source of truth, Conflict detection.
<!-- GENERATED:END -->

## How-to

_To be written when the module is built._
