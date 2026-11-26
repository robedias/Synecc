<!-- GENERATED:START (from synecc-catalog.json; do not edit inside) -->
# M04 Data integration and connectors

Brings data from every DDI and network platform into one normalized, versioned model, read-only.

*Phase P1 · Priority MVP*

## What you can do

- **Connector framework** (Built): Open Administration > Integration > Connectors. Add one connector per platform of a company (Infoblox NIOS WAPI, Infoblox Universal DDI API key, or a Microsoft collector drop folder), then Test connection and Run now. The worker reads each one on its schedule; nothing is ever written to the platforms.
- **Infoblox importer** (Built): Upload an Infoblox CSV export in Admin > Imports, or schedule the WAPI connector.
- **Microsoft importer** (Built): Upload the Microsoft IPAM export folder (zip) in Admin > Imports.
- **Snapshots and change detection** (Built): Administration > Integration > Imports and changes. Open a run to see what changed and, for administrators, the rows that could not be read.
- **Credentials** (Built): Credentials are stored in the vault; SyNECC shows only who set them and when.
- **CMDB connector (read-only)** (Built): Network Assets > Inventory > CMDB items. Connect the CMDB under Administration > Integration > Connectors (CMDB CSV drop folder or ServiceNow).
- **Infoblox Universal DDI (CSP) connector** (Built): Admin > Connectors > Infoblox Universal DDI. Paste a read-only API key from the CSP portal; SyNECC reads IP spaces, subnets, ranges, zones and records.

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

### Connect a platform (administrators)

1. Open **Administration > Integration > Connectors** and press **Add connector** (Alt+N).
2. Choose the company and the platform:
   - **Infoblox NIOS (WAPI)**: URL of the Grid Master (https://…), a read-only API user and its password.
   - **Infoblox Universal DDI (API key)**: https://csp.infoblox.com (or your regional portal) and a service-user API key with a read-only role.
   - **Microsoft DHCP/DNS/IPAM (collector)**: run `scripts/collectors/microsoft-ddi-collector.ps1` on a Windows host in the customer network (it only reads, with Get-* cmdlets) and give SyNECC the folder it writes to.
3. Set how often to read it (every 15 minutes to once a week; daily by default) and **Save**.
4. Open the connector and press **Test connection** (one read-only call), then **Run now**. The status shows Active with the last result, or Failed with the reason.

Passwords and API keys are stored encrypted and never shown again; leave the field empty when editing to keep them. SyNECC never writes to the platforms. A failed run keeps the data from the last good run.

### Load files by hand

See the README: `pnpm run import:dry-run` checks an export without loading it, and `pnpm run import:load` loads one into a company.

### Follow imports and changes (M04.4)

1. Open **Administration > Integration > Imports and changes** and choose the company in the top bar.
2. Each row is one import: started time, source, connector, **Mode** (Full, or Incremental for Universal DDI), **Result**, and how many objects were **New**, **Changed**, **Removed** and **Unchanged**.
3. **Partial** means SyNECC kept every object it already had: the fetch stopped early, or more than 2% of the rows could not be read. The **Note** column says which.
4. Open a run to see each change (object created, changed or removed). Platform administrators also see the rows that could not be read, with the raw payload the platform sent.

How imports work now:

- Every object keeps its identity from run to run (matched on its natural key, for example IP space and CIDR for a subnet, zone, name, type and data for a DNS record). Its first-seen date, last-seen date and the platform's own key and timestamps are kept.
- An object that disappears from the platform is removed only after a complete full run with fewer than 2% failed rows, and the removal is logged.
- Universal DDI runs incrementally from the last watermark (with 5 minutes of overlap) and does a full reconcile at least once a week.

### Where to find the connectors

- **DDI Operations > Overview > Data sources** shows, for the company chosen in the top bar, every connector with its status, last and next run, the freshness of each source and the latest imports. Administrators can **Test connection** and **Run now** from there.
- **Administration > Integration > Connectors** is where platform administrators add, change, enable or disable connectors for any company (grid icon at the top left > Administration). Ctrl+K and `connectors` jumps there too.
- These screens need sign-in; the demo mode without sign-in shows placeholders.

### Connect a CMDB (M04.6)

1. Administration > Integration > Connectors > **Add connector**, Platform **CMDB (CSV export in a drop folder)** or **ServiceNow CMDB (Table API)**.
2. CSV: give the drop folder; SyNECC reads the newest .csv there. Column names such as `sys_id`, `name`, `ip_address`, `mac_address`, `sys_class_name`, `location`, `owned_by` are recognised; other columns are kept as attributes.
3. ServiceNow: the instance URL (https://<instance>.service-now.com), a user with the read-only role `snc_read_only` (or `itil`) and its password. SyNECC only reads configuration items that have an IP address.
4. **Network Assets > Inventory > CMDB items** lists the items with their network, DNS name and findings; subnet endpoints and IP addresses show the CMDB name too.
