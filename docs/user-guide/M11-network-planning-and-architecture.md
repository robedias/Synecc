<!-- GENERATED:START (from synecc-catalog.json; do not edit inside) -->
# M11 Network planning and architecture

Tools for architects to plan new sites and networks from free space: calculator, VLSM planner, site templates and capacity forecasts. Plans are stored and exported, not pushed to platforms in v1.

*Phase P2 · Priority MVP*

## What you can do

- **Subnet calculator and VLSM planner** (Specified): Planning > Calculator. Start from a free block, click Divide until the sizes fit, and save the result as a plan.
- **Site and network builder** (Not started): Planning > New site. Pick a template and a size; SyNECC proposes subnets from free space and checks overlaps.
- **Capacity forecasting** (Not started): Forecasts need 30+ days of snapshots.
- **Plan-to-change interface (prepares M22)** (Specified): A saved plan can be exported as a change set. In version 2 the same change set is sent for approval and applied to the platform.

## Where the data comes from

- **Reports and compliance**: Plans export as reports for approval.
- **Write-back and automation (v2)**: In v2 an approved plan becomes a change request.
- **Write-back and automation (v2)**: Change sets from plans are the input of write-back adapters.

## Before you start

- IPAM data (M05)
- Site hierarchy (M09.2)

## Terms

Top-down network design, Hierarchical addressing and summarization, VLSM, Address plan templates, Capacity forecasting (trend, seasonality), What-if scenarios, Prefix trie, Buddy allocation, Nibble boundaries (IPv6).
<!-- GENERATED:END -->

## How-to

_To be written when the module is built._
