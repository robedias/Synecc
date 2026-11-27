<!-- GENERATED:START (from synecc-catalog.json; do not edit inside) -->
# M19 Administration and settings

Operating SyNECC itself: imports, retention, backup, system health, search index and global defaults.

*Phase P1 · Priority MVP*

## What you can do

- **Imports and connector admin** (Built): DDI Operations > Overview > Data sources shows where the company's data comes from; add or change connectors under Administration > Integration > Connectors.
- **Retention and backup** (Built): Administration > Operations > System health and defaults (retention); scripts/backup.ps1 and scripts/restore-check.ps1 for backups.
- **System health and defaults** (Built): Administration > Operations > System health and defaults (health for platform administrators; defaults readable by everyone).
- **Not applicable to SyNECC** (Not started): Kept only as design reference.
- **Device licence and software lifecycle** (Built): Network Assets > Lifecycle > Licences and software.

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

### System health and defaults (M19.3, M19.2)

- **Administration > Operations > System health and defaults** shows platform administrators whether the worker is alive, which connectors failed or are overdue, the imports of the last 24 hours, the database size and schema version, and when retention last ran.
- The **Defaults and retention** table sets the utilisation thresholds of new companies, the interval of new connectors, and how many days each kind of history is kept. Everyone can read it; administrators change it; every change is in the Audit log. The audit trail itself is never purged.

### Back up and prove the restore (M19.2)

1. Run `.\scripts\backup.ps1` (options `-OutDir backups -Keep 14`). It writes a compressed dump of the database to `backups\` (git-ignored) and keeps the newest 14.
2. Run `.\scripts\restore-check.ps1`. It restores the newest backup into a temporary database, compares row counts with the live database and drops the copy.
3. In production the hosting platform's backups replace these scripts once hosting is decided.

### Licences and software (M19.5)

**Network Assets > Lifecycle > Licences and software** lists each device model with its end of support and the software versions in use, and the licences or support contracts expired or expiring within 60 days.
