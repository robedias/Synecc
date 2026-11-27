<!-- GENERATED:START (from synecc-catalog.json; do not edit inside) -->
# M11 Network planning and architecture

Tools for architects to plan new sites and networks from free space: calculator, VLSM planner, site templates and capacity forecasts. Plans are stored and exported, not pushed to platforms in v1.

*Phase P2 · Priority MVP*

## What you can do

- **Subnet calculator and VLSM planner** (Built): Planning > Calculator. Start from a free block, click Divide until the sizes fit, and save the result as a plan.
- **Site and network builder** (Not started): Planning > New site. Pick a template and a size; SyNECC proposes subnets from free space and checks overlaps.
- **Capacity forecasting** (Built): Planning > Addressing > Capacity forecast.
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

### Capacity forecast (M11.3)

**Planning > Addressing > Capacity forecast** uses the daily utilisation history to draw a straight-line trend for the company, each site and each subnet, and says when each reaches the company's warning and critical thresholds. Subnets are sorted by the soonest to fill. The forecast needs at least two days of history; the demo data has 13 weeks.
