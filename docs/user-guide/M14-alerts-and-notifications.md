<!-- GENERATED:START (from synecc-catalog.json; do not edit inside) -->
# M14 Alerts and notifications

Rules that turn capacity, conflict and sync problems into alerts and notify the right team.

*Phase P3 · Priority MVP*

## What you can do

- **Alert rules** (Built): Open Security and Logs > Alerts > Alert rules (administrators change them). Default rules: subnet 90% full, critical findings (IP conflict, licence expired, device down), connector failed, data older than 48 hours.
- **Alert feed** (Built): The bell in the top bar shows open alerts of the selected company. Security and Logs > Alerts > Alert inbox lists them; open one to acknowledge, resolve or comment. Alerts resolve automatically when the condition disappears.
- **Channels** (Not started): Admin > Notifications.
- **Alert intake from mailboxes and Serval** (Specified): Alerts > Sources. Add a mailbox or the Serval connector; parsing rules turn messages into alerts on the right customer.

## Where the data comes from

- **Email (SMTP)**: SMTP notifications.
- **Microsoft Teams**: Microsoft Teams webhook.
- **ServiceNow CMDB**: Optional incident creation (P5).
- **Alert mailboxes**: Microsoft Graph or IMAP read-only access to alert mailboxes.
- **Serval (ticketing)**: Import alerts and incidents raised in Serval.

## Before you start

- Snapshots (M04.4)
- Governance teams (M03.2)

## Terms

Thresholds and hysteresis, Severity, Acknowledge and resolve, Routing by governance, Alert fatigue.
<!-- GENERATED:END -->

## How-to

_To be written when the module is built._
