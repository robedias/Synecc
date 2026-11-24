<!-- GENERATED:START (from synecc-catalog.json; do not edit inside) -->
# M16 Audit

Immutable record of logins, governance changes, imports and every data change detected between snapshots.

*Phase P2 · Priority MVP*

## What you can do

- **Change log** (Specified): Audit > Changes. Open an event to see exactly what changed.
- **Access audit** (Specified): Audit > Access.
- **Domain audits and summary** (Not started): Later as saved filters of the one audit log.
- **Syslog ingestion at scale** (Specified): Audit > Log sources. Point devices or relays at the SyNECC syslog collector; events appear per customer within seconds.
- **Log analytics, patterns and regex filters** (Specified): Audit > Log analytics. Write a regular expression or pick a detected pattern; save it as a filter or a report.
- **Support bundle and archive analyzer** (Specified): Audit > Bundles. Upload a support bundle; SyNECC extracts the logs, indexes them and keeps them for comparison.

## Where the data comes from

- **SIEM (Splunk, Elastic)**: Stream or export audit events (P5).
- **Syslog sources**: Syslog relays and devices send to the SyNECC collector.

## Before you start

- Snapshots (M04.4)
- Identity events (M02)

## Terms

Append-only log, Before/after diff, Retention (7 years), Who, what, when, where, Columnar storage, Log template mining, Streaming decompression, Regular expressions (RE2, linear time).
<!-- GENERATED:END -->

## How-to

_To be written when the module is built._
