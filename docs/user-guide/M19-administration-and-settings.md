<!-- GENERATED:START (from synecc-catalog.json; do not edit inside) -->
# M19 Administration and settings

Operating SyNECC itself: imports, retention, backup, system health, search index and global defaults.

*Phase P1 · Priority MVP*

## What you can do

- **Imports and connector admin** (Built): DDI Operations > Overview > Data sources shows where the company's data comes from; add or change connectors under Administration > Integration > Connectors.
- **Retention and backup** (Not started): Later.
- **System health and defaults** (Not started): Later.
- **Not applicable to SyNECC** (Not started): Kept only as design reference.
- **Device licence and software lifecycle** (Designed): Admin > Licences and versions. See what expires soon, which devices run old versions and which advisories affect them.

## Where the data comes from

- **PostgreSQL**: Backups and retention jobs.
- **NVD and CISA KEV**: NVD CVE API and CISA KEV catalogue for advisories.
- **Vendor security advisories**: Vendor security advisories (for example Cisco PSIRT openVuln API, Infoblox advisories).

## Before you start

- Hosting decision for backups

## Terms

Data retention, Backup and restore, Health checks, Configuration as data.
<!-- GENERATED:END -->

## How-to

### Data sources (M19.1)

**DDI Operations > Overview > Data sources** is the place to check where a company's data comes from and whether it is fresh: connectors with status and messages, sources older than 48 hours, and the latest imports with their changes. Use **Imports and changes** for the full history.
