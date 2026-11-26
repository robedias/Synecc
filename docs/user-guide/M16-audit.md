<!-- GENERATED:START (from synecc-catalog.json; do not edit inside) -->
# M16 Audit

Immutable record of logins, governance changes, imports and every data change detected between snapshots.

*Phase P2 · Priority MVP*

## What you can do

- **Change log** (Specified): Audit > Changes. Open an event to see exactly what changed.
- **Access audit** (Designed): Audit > Access.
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

### Review changes, sign-ins and sign-outs (M16.2)

1. Open **Governance > Access > Audit log** (platform administrators).
2. Every change to customers, teams, people, grants, connectors and alert rules is listed with who, when and the changed fields.
3. **Sign in** is recorded once per sign-in session (the first time SyNECC sees that session) and **Sign out** when the person signs out from SyNECC. Filter **Action** to see only sign-ins or sign-outs. Failed sign-ins and multi-factor events are recorded by Keycloak and will be imported later.
