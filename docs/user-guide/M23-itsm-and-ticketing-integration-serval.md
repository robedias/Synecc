<!-- GENERATED:START (from synecc-catalog.json; do not edit inside) -->
# M23 ITSM and ticketing integration (Serval)

Connects SyNECC to the Serval ticket tool: read tickets and alerts linked to customers, devices and subnets; later open tickets from SyNECC alerts and plans.

*Phase P3 · Priority MVP*

## What you can do

- **Serval connector** (Specified): Admin > Connectors > Serval. Add the API token and map accounts to customers.
- **Ticket context in SyNECC** (Not started): Object pages show related Serval tickets.
- **Ticket creation (v2)** (Not started): Version 2.

## Where the data comes from

- **Serval (ticketing)**: Serval public REST API (public.api.serval.com, bearer token, OpenAPI v2) and webhooks: read tickets in v1; POST /v2/tickets to create tickets in v2.
- **Alerts and notifications**: Serval alerts become SyNECC alerts.
- **Write-back and automation (v2)**: Approved plans open change tickets in v2.

## Before you start

- Serval API access and documentation
- Governance customers mapped to Serval accounts

## Terms

Incident and change records, Correlation by customer, device and subnet, Bidirectional links (v2).
<!-- GENERATED:END -->

## How-to

_To be written when the module is built._
