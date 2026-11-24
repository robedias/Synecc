# Business rules and domain

> **For AI agents:** if a requested feature conflicts with these rules, or something is not covered here, stop and ask the user.

---

## 1. Domain overview
- **Purpose:** SyNECC gives Systal teams and their customers one correlated view of DNS, DHCP, IPAM and network assets across every platform a customer runs (Infoblox, Microsoft, later BlueCat, BIND, cloud DNS and device data). Network architects use it to decide how to expand networks and create new sites and subnets. Version 1 produces dashboards and reports only.
- **Actors:** Systal platform admins, Systal teams (engineers, architects, account managers), customer admins, customer users. All access flows through governance grants.

---

## 2. Invariants (never violated)
1. Every business object belongs to exactly one customer.
2. A person sees a customer's data only through an access grant (direct or through a team) for that customer and that module (DNS, DHCP, IPAM, Devices, Audit). Enforced by database row-level security.
3. Version 1 never writes to customer platforms or network devices. Connectors and collectors use read-only credentials.
4. Importers never invent data (masks, sizes, SOA values, zone names). Unparseable input becomes a visible import error.
5. Duplicates across Infoblox network views, DNS views or Microsoft servers are kept and labelled, never merged silently.
6. Audit events are append-only and kept for 7 years.
7. Network discovery runs only inside customer-approved scope fences, with SNMPv3 read-only access.

---

## 3. Main workflows
### Onboard a customer
1. Create the customer, brands, regions and sites.
2. Add connectors and credentials (vault) or upload exports.
3. Grant teams and people access per module.
4. Run the first import; review the import log; publish dashboards.

### Plan a new site
1. Pick the customer and region supernet.
2. Choose a site template; SyNECC proposes subnets from real free space and checks overlaps.
3. Export the plan for approval (v1); in v2 it becomes a change request.

---

## 4. Glossary
See `docs/help/HELP_INDEX.md` (generated from the catalogue glossary).
