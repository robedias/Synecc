# SyNECC module catalogue

Generated from `synecc-catalog.json` (version 0.8.0-p2, updated 2026-11-24). Do not edit by hand.

> Every change to a module updates this file (stage, functions, objects), the help entries and the user guide in the same pull request.

## Modules at a glance

| ID | Module | Group | Phase | Priority | Progress |
| --- | --- | --- | --- | --- | --- |
| M01 | Platform shell and experience | Platform | P2 | MVP | 60% |
| M02 | Identity and access | Platform | P1 | MVP | 52% |
| M03 | Governance | Platform | P1 | MVP | 60% |
| M04 | Data integration and connectors | Data | P1 | MVP | 60% |
| M05 | IPAM | Core DDI | P2 | MVP | 60% |
| M06 | DHCP | Core DDI | P2 | MVP | 60% |
| M07 | DNS | Core DDI | P2 | MVP | 36% |
| M08 | Network discovery | Network | P4 | Later | 0% |
| M09 | Network asset inventory | Network | P2 | MVP | 40% |
| M10 | Topology and network explorer | Network | P4 | Later | 0% |
| M11 | Network planning and architecture | Network | P2 | MVP | 35% |
| M12 | Overview and analytics dashboards | Insight | P2 | MVP | 45% |
| M13 | Reports and compliance | Insight | P3 | MVP | 20% |
| M14 | Alerts and notifications | Insight | P3 | MVP | 35% |
| M15 | Security posture | Insight | P5 | Later | 5% |
| M16 | Audit | Insight | P2 | MVP | 27% |
| M17 | Performance and service monitoring | Insight | P5 | Later | 5% |
| M18 | Network tools | Network | P5 | Gated | 5% |
| M19 | Administration and settings | Platform | P1 | MVP | 48% |
| M20 | Documentation and help | Platform | P0 | MVP | 50% |
| M21 | Public API and data feeds | Data | P3 | Later | 0% |
| M22 | Write-back and automation (v2) | Data | P6 | v2 | 0% |
| M23 | ITSM and ticketing integration (Serval) | Data | P3 | MVP | 7% |
| M24 | Capacity and data volume | Platform | P1 | MVP | 47% |
| M25 | Assistant and guided learning | Platform | P3 | MVP | 60% |

## M01 Platform shell and experience

The persistent frame every screen lives in: app switcher, top bar with breadcrumbs, global command palette, profile and notifications, a collapsible sidebar, and one standard CRUD engine (data grid + drawer) for every record type.

- **Group / phase / priority:** Platform / P2 / MVP
- **Depends on:** M02 Identity and access, M03 Governance
- **Personas:** Network Architect, DDI Architect, Network Engineer
- **Concepts:** Information architecture, Persistent app shell, Collapsible hierarchical navigation, Command palette, Standard CRUD lifecycle, Data grid (filter, sort, page, bulk actions), Design tokens, Accessibility (WCAG 2.1 AA), Responsive layout, Global search indexing
- **Network knowledge and standards:** WCAG 2.1, CSS custom properties, Stitch design systems (SyNECC Command Console, Systal Command Center, Nexus Command, Systal Command, Systal Light)
- **Books:** Information Dashboard Design (2nd edition); Storytelling with Data
- **Prerequisites:** Palette decision (done); Identity (M02) for the user menu; Governance (M03) for the customer switcher

**Correlations**

- Documentation and help: Help button opens the indexed help at the current screen's topic.
- Alerts and notifications: Alert bell shows open alerts for the selected customer.

| Submodule | Stage | Functions | Objects | Stitch screens |
| --- | --- | --- | --- | --- |
| M01.1 App shell and navigation | Built | App switcher (3x3 grid, top left) swaps the sidebar between module contexts without reloading; Top bar: breadcrumbs, global search (Ctrl+K), customer switcher, world clocks, notifications, light/dark toggle, profile; Collapsible sidebar: icons only when collapsed, floating submenu on hover; Accordion groups with indented submenus; Favorites (up to 5 pinned screens) and recent screens on top of the sidebar; Breadcrumbs are links: the module opens a map of every module and screen, the group lists its screens, the screen closes the open record; Back button and Alt+Left return to the previous screen | Module context, Navigation group, Navigation item, Favorite, Recent screen, User preference | dashboard_1_executive_overview |
| M01.2 Palettes and appearance | Built | Five palettes, one default; Dropdown switcher in the top-right corner; Choice saved to the user profile | Palette, Design token | appearance_interface_settings |
| M01.3 Global search | Built | Command palette (Ctrl+K): screens, records and actions by keywords; Server-side search by IP, prefix, MAC, host and DNS names, zones, sites, devices and CMDB items, in every company and module the person is granted; A result switches to its company, opens its screen and its record | Search index entry | search_index_configuration |
| M01.4 Standard CRUD engine (data grid + drawer) | Built | Data grid: instant search, column filters, advanced filter panel, sorting, 10/25/50/100 rows, compact or comfortable density; Bulk actions on selected rows: export CSV, change status, delete (with confirmation); Row actions: edit (pencil) or view (eye) when the role cannot edit; delete (bin) always asks first; Record drawer with Previous / Next across the filtered list; Fixed action bar: Save (Ctrl+S), Save and new, Cancel (Esc) with unsaved-changes warning, Delete on the opposite side; Add with Alt+N; toasts confirm every save; Platform data (DNS, DHCP, IPAM) opens in view mode only: v1 never writes back | Entity definition, Grid query, Saved view, Bulk action, Record form |  |

## M02 Identity and access

Platform-independent login for Systal staff and customer staff, with MFA, sessions and profile.

- **Group / phase / priority:** Platform / P1 / MVP
- **Depends on:** none
- **Personas:** Network Engineer
- **Concepts:** Authentication vs authorization, OpenID Connect, MFA (TOTP, WebAuthn), Session management, Brute-force protection, IANA time zone database, Daylight saving rules
- **Network knowledge and standards:** OpenID Connect Core 1.0, RFC 6749 OAuth 2.0, RFC 7636 PKCE, RFC 6238 TOTP, WebAuthn Level 2, OWASP ASVS, IANA tz database, ISO 8601, Keycloak security advisories (GitHub, CVE)
- **Books:** OAuth 2 in Action; Keycloak - Identity and Access Management for Modern Applications (2nd edition)
- **Prerequisites:** Approve Keycloak (open question); Container runtime in Dev

**Correlations**

- Keycloak: OpenID Connect authorization code flow with PKCE; Keycloak holds credentials and MFA.
- Microsoft Entra ID (optional): Optional identity brokering later; never required.
- Governance: The identity proves who the person is; governance decides what they may see.

| Submodule | Stage | Functions | Objects | Stitch screens |
| --- | --- | --- | --- | --- |
| M02.1 Login and MFA | Built | Login page with SyNECC branding; MFA enrolment and enforcement by role; Lockout after 5 failed attempts; Password reset | Person, Credential (in Keycloak), Session | mfa_authentication_hub |
| M02.2 Profile | Built | Time zone and palette; Company selected and screen shown at sign-in; List of my active grants | Person, User preference | user_profile_settings |
| M02.3 Platform hardening | Built | Security headers on every API answer (nosniff, no framing, no referrer, CSP for the API, HSTS over https), no caching of API answers; Lower rate limits on heavy routes (reports 30/min, Excel export 20/min, connector test and run 10/min); Web content security policy and HTTPS termination at deployment, once hosting is decided | Security policy | platform_hardening_cockpit |
| M02.4 Keycloak security evaluation and hardening | Specified | Review Keycloak security advisories and CVE history before adoption; Hardening checklist (admin console not public, TLS only, brute-force detection, MFA required, short token lifetimes, audit events on); Patch policy: follow supported releases; Annual penetration test of the login flow | Security review, Hardening control | platform_hardening_cockpit |
| M02.5 User settings and world clocks | Built | Default time zone (GMT offset) per user; all dates shown in it; Date and number format, language; World clocks: add several time zones as live clocks in the top bar; Time zone converter: pick a time, see it in every added zone (maintenance windows across customers) | User preference, World clock, Time zone | user_profile_settings |

## M03 Governance

Decides who sees what: customers, teams, people and access grants per customer and per module, for Systal and customer staff.

- **Group / phase / priority:** Platform / P1 / MVP
- **Depends on:** M02 Identity and access
- **Personas:** DDI Architect
- **Concepts:** Multi-tenancy, Role-based access control, Attribute scope (customer x module), Least privilege, Separation of duties, Row-level security
- **Network knowledge and standards:** PostgreSQL row-level security, ISO/IEC 27001:2022 Annex A 5.15-5.18 (access control), NIST SP 800-53 AC family
- **Books:** Designing Data-Intensive Applications
- **Prerequisites:** Identity (M02); Database with RLS (P0)

**Correlations**

- PostgreSQL: Grants drive row-level security policies on every customer table.
- Audit: Every grant change is written to the audit log.

| Submodule | Stage | Functions | Objects | Stitch screens |
| --- | --- | --- | --- | --- |
| M03.1 Customers and onboarding | Built | Create customer; Brands, regions and sites under a customer; Onboarding checklist (connectors, users, first import) | Customer, Brand, Region, Site | tenant_onboarding_hub, dashboard_9_multi_tenancy, dashboard_9_multi_tenancy_management |
| M03.2 Teams and people | Built | Create teams; Add Systal or customer people to teams; Customer admins manage their own people | Team, Person, Team membership | user_management_dashboard |
| M03.3 Access matrix | Built | Grant a team or person a role on a customer; Limit a grant to modules (DNS, DHCP, IPAM, Devices, Audit); Validity dates; Effective-access preview; Access section in every team and person: see their grants, grant access with module checkboxes, change or revoke | Access grant, Role, Module scope | rbac_configuration |
| M03.4 Access review | Built | Grants per company with attention flags: expired, ending within 30 days, not started, never signed in, no sign-in for 90 days, disabled person or inactive team, team without members; Review sign-off per company every 90 days, recorded and audited; Report of grants per customer (Access review screen) | Access review | rbac_change_audit |

## M04 Data integration and connectors

Brings data from every DDI and network platform into one normalized, versioned model, read-only.

- **Group / phase / priority:** Data / P1 / MVP
- **Depends on:** M03 Governance
- **Personas:** DDI Architect, Network Engineer
- **Concepts:** ETL and ELT, Idempotent import, Snapshots and change data capture, Data normalization, Source of truth, Conflict detection
- **Network knowledge and standards:** Infoblox WAPI and CSV import format, Microsoft IPAM, DNS and DHCP PowerShell modules, RFC 1035 zone data, Data quality dimensions, Infoblox Universal DDI / BloxOne DDI REST API (IP spaces, address blocks, subnets, ranges, zones)
- **Books:** Designing Data-Intensive Applications; IP Address Management: Principles and Practice
- **Prerequisites:** Governance (customers exist); Anonymized fixtures from the WPP Infoblox and Microsoft exports; Data path decision (open question)

**Correlations**

- Infoblox NIOS: CSV export import (P1), WAPI v2.x read-only polling (P3).
- Microsoft IPAM: IPAM PowerShell export CSV (P1), PowerShell remoting read-only (P3).
- Microsoft DNS: Via the IPAM export or Get-DnsServer* cmdlets.
- Microsoft DHCP: Via the IPAM export or Get-DhcpServer* cmdlets.
- BlueCat Address Manager: Address Manager REST API (P5).
- BIND: Zone files or AXFR from an allowed host (P5).
- Azure DNS / Route 53: Azure DNS and Route 53 APIs (P5).
- ServiceNow CMDB: CMDB Table API read (P5).
- Secrets vault: Connector credentials are read from the secrets vault at run time.
- Infoblox Universal DDI (CSP): Universal DDI REST API on the Infoblox Cloud Services Portal (csp.infoblox.com, /api/ddi/v1/..., 'Authorization: Token' API key, Swagger/OpenAPI specs), read-only (MVP).

| Submodule | Stage | Functions | Objects | Stitch screens |
| --- | --- | --- | --- | --- |
| M04.1 Connector framework | Built | One plugin per vendor and method; Read-only contract; Schedules and retries; Run log with row-level errors | Connector, Platform instance, Import run, Import error | dashboard_10_integration_status, dashboard_6_integration_health |
| M04.2 Infoblox importer | Built | Parse CSV export (header-* rows); Network views and DNS views kept apart; Extensible attributes to tags | Network, Network container, Range, Fixed address, Host record, Zone, Record, Member |  |
| M04.3 Microsoft importer | Built | Parse the 16 IPAM export CSVs; Per-server scopes and zones; Exclusions and reservations | Subnet, Scope, Reservation, Exclusion, Zone, Record, Server |  |
| M04.4 Snapshots and change detection | Built | Snapshot per import run; Diff between runs (added, changed, removed); Feeds audit and trends; Upsert on natural keys: objects keep their id across imports, with first and last seen, content hash, platform key and timestamps; Objects missing from the source are removed only after a complete full run with under 2% failed rows; otherwise the run is partial; Incremental runs for Universal DDI from a watermark (5 minutes overlap), full reconcile at least weekly; Per-run counts (new, changed, unchanged, removed, failed), import errors with raw payload (administrators), change log per object | Snapshot, Change | api_sync_audit |
| M04.5 Credentials | Built | Store connector credentials in the vault; Test connection; Rotation reminder | Credential reference | integration_credential_vault |
| M04.6 CMDB connector (read-only) | Built | CMDB CSV export read from a drop folder (ServiceNow column names recognised; other columns kept as attributes); ServiceNow Table API (cmdb_ci, CIs with an IP address) with a read-only user, paged, GET only; Each CI tied to its most specific network; shown in subnet endpoints, IP addresses and the CMDB items list; Checks: CI address in no known network, CI name different from DNS, CI address missing from IPAM | CMDB configuration item, CMDB source | cmdb_ipam_global_sync_hub, cmdb_ipam_synchronization_hub |
| M04.7 Infoblox Universal DDI (CSP) connector | Built | Read IPAM, DNS and DHCP objects from the Infoblox Cloud Services Portal using the Universal DDI REST API; API key per customer from the vault, read-only role; Paging and incremental sync; Same normalized model as NIOS | Platform instance (UDDI), IP space, Address block, Subnet, Range, Fixed address, Auth zone, Record | dashboard_10_integration_status |

## M05 IPAM

Every IPv4 and IPv6 block, subnet and address per customer, with hierarchy, utilization and conflicts.

- **Group / phase / priority:** Core DDI / P2 / MVP
- **Depends on:** M04 Data integration and connectors
- **Personas:** DDI Architect, Network Architect
- **Concepts:** Address utilization, CIDR and VLSM, Correlation by IP address, Forward/reverse DNS consistency, IPv6 /48-/64 planning, Overlap and conflict detection, RFC 1918 private space, Supernet and subnet hierarchy
- **Network knowledge and standards:** RFC 4632 CIDR, RFC 1918, RFC 6890 special-purpose addresses, RFC 4291 IPv6 addressing, RFC 6177 IPv6 end-site assignment
- **Books:** IP Address Management: Principles and Practice; IP Address Management (2nd edition); IPv6 Address Planning; IPv6 Essentials (3rd edition); TCP/IP Illustrated, Volume 1 (2nd edition)
- **Prerequisites:** Importers (M04.2, M04.3); cidr/inet utilities package

**Correlations**

- DHCP: Ranges and reservations inside a subnet feed its utilization.
- DNS: PTR and A records link names to addresses.
- Network asset inventory: Addresses link to devices by MAC and hostname.
- Network planning and architecture: Free space feeds the planner.
- DNS: Each IP is joined to its A/AAAA and PTR records; mismatches become findings.
- Data integration and connectors: CMDB items arrive through the CMDB connector (M04.6) and join on IP address.

| Submodule | Stage | Functions | Objects | Stitch screens |
| --- | --- | --- | --- | --- |
| M05.1 IPAM dashboard | Built | Total, used, free per customer; Top subnets near exhaustion; Growth trend; Per-customer utilisation thresholds (default warning 80%, critical 95%) for subnets and DHCP ranges; Daily utilisation history and trend on the executive dashboard | Address space | ipam_global_dashboard |
| M05.2 Subnet tree and detail | Built | Containers > subnets tree per network view; Subnet page with ranges, reservations, records, devices; IP heatmap per subnet | Network container, Subnet, IP address | subnet_management_with_tooltips, visual_ip_heatmap_with_tooltips |
| M05.3 Address inventory | Built | Search and filter every address; Export CSV | IP address | ip_asset_inventory |
| M05.4 Overlaps and conflicts | Built | Overlapping subnets across views and platforms; Same IP on two MACs; Reservations outside scope; Finding lifecycle: open, acknowledged, accepted risk (reason and expiry, at most a year); first and last seen kept across imports; resolved findings kept in the history | Conflict | ipam_security_conflict_monitor |
| M05.5 Reclamation | Built | Stale addresses (not seen, no lease, no DNS); Reclaim candidates report | Reclaim candidate | ip_lifecycle_reclamation |
| M05.6 IPv6 and VLAN views | Built | VLANs per site with their networks, IP versions (IPv4 only, IPv6 only, dual stack) and the ports that carry them; IPv6 prefix hierarchy with parent prefix, addresses, AAAA records and the IPv4 network of the same VLAN; Check: IPv6 subnet with addresses but no AAAA record | IPv6 prefix, VLAN | dashboard_14_ipv6_management, ipv6_global_transition, ipv4_ipv6_subnet_mapper, vlan_logical_distribution, asset_aware_subnet_intelligence |
| M05.7 Network-to-endpoint correlation | Built | Open a subnet and see every endpoint in it: IPAM addresses, DHCP leases and reservations, DNS records and CMDB items; Join on (customer, IP address): IP <-> DNS A/AAAA and PTR records <-> CMDB configuration item <-> device interface; Findings: A record with no matching PTR, PTR with no A record, A record pointing outside every known subnet, CMDB item with an IP in no subnet, IP in use but not in IPAM; Same view from any side: open a DNS record, an IP or a CMDB item and see its subnet, names and owner | Endpoint, Correlation link, Correlation finding, CMDB configuration item |  |
| M05.8 Network attributes | Built | Every attribute the platform sends on a network or container (extensible attributes, tags, custom fields) shown in the subnet detail; Location of each network (region, country, state, city, site, building, address), own or inherited from the container above; Check: network without any site attribute on it or above it | Subnet attribute |  |

## M06 DHCP

Scopes and ranges, reservations, exclusions and options across all DHCP platforms, with pool utilization.

- **Group / phase / priority:** Core DDI / P2 / MVP
- **Depends on:** M04 Data integration and connectors, M05 IPAM
- **Personas:** DDI Architect, Network Engineer
- **Concepts:** DORA exchange, Scopes, ranges and superscopes, Reservations vs fixed addresses, Exclusions, DHCP options, Failover
- **Network knowledge and standards:** RFC 2131 DHCP, RFC 2132 options, RFC 8415 DHCPv6, RFC 3046 relay agent information, Microsoft DHCP failover, Infoblox DHCP ranges and fixed addresses
- **Books:** The DHCP Handbook (2nd edition); IP Address Management: Principles and Practice
- **Prerequisites:** IPAM subnets (M05.2)

**Correlations**

- IPAM: Every range sits in a subnet.
- Network asset inventory: Reservations and leases identify devices by MAC.

| Submodule | Stage | Functions | Objects | Stitch screens |
| --- | --- | --- | --- | --- |
| M06.1 DHCP overview and pool utilization | Built | Utilization per range and scope; Pools above 70/85/90%; Per-server view; Range utilisation from recorded addresses and active leases against the customer thresholds (warning and full) | Scope, Range, Server | dashboard_3_dhcp_operations_center, dhcp_operations_center, dhcp_pool_utilization, dhcp_scope_analytics |
| M06.2 Reservations | Built | All fixed addresses, host addresses and reservations with MAC, DNS names, subnet and site; Reservation inside a dynamic pool, duplicated MAC, lease for another MAC on a reserved address | Reservation, Fixed address | dashboard_16_dhcp_reservation_manager, dhcp_reservation_manager |
| M06.3 Options | Built | Options per server, client class, network (scope), range and fixed address: code, name, value, vendor and user class; Each option tied to its subnet and site; Check: option 3 (routers) outside its subnet; Differences from a customer standard (later); Check: scope or range option overriding the server value of a standard option (6, 15, 42, 44, 66) | DHCP option | dhcp_option_management |
| M06.4 Failover and conflicts | Built | Failover relationships; Address conflicts and declines; Servers and failover screen: DHCP failover partner, mode and state from NIOS, Microsoft DHCP and the collectors; Check: failover not in normal state (critical) | Failover relationship | dhcp_failover_status, dhcp_conflict_monitor |
| M06.5 Lease and client insight | Built | Leases from every DHCP server with state, MAC, host name, start and end, server; Each lease tied to its subnet, range and site; Check: active lease for another MAC on a fixed or reserved address; Lease history and client fingerprints (later) | Lease, DHCP fingerprint | dhcp_lease_activity, dhcp_client_insights |

## M07 DNS

Zones, views and records across all DNS platforms, with zone health and record hygiene.

- **Group / phase / priority:** Core DDI / P2 / MVP
- **Depends on:** M04 Data integration and connectors
- **Personas:** DDI Architect
- **Concepts:** Zones, delegation and views (split horizon), SOA and NS, Forward and reverse zones, TTL, Stale and orphan records, DNSSEC chain of trust
- **Network knowledge and standards:** RFC 1034 / 1035, RFC 2136 dynamic update, RFC 2181 clarifications, RFC 4033-4035 DNSSEC, RFC 5936 AXFR, RFC 8499 terminology
- **Books:** DNS and BIND (5th edition); DNSSEC Mastery (2nd edition)
- **Prerequisites:** Importers (M04.2, M04.3)

**Correlations**

- IPAM: A/AAAA and PTR records are matched to addresses.
- Network asset inventory: Host names link records to devices.

| Submodule | Stage | Functions | Objects | Stitch screens |
| --- | --- | --- | --- | --- |
| M07.1 Zones and zone health | Built | Zones per view and server; Checks: SOA, NS count, empty zone, missing reverse; Zone SOA serial, primary and secondary servers, dynamic update, Active Directory integration and aging settings | Zone, View, Server | dashboard_15_dns_zone_health |
| M07.2 Record explorer | Built | Search records by name, type, value; Round-robin and multi-value records kept; Record TTL in seconds, aging timestamp, dynamic flag, MX/SRV priority, weight and port, last queried (NIOS) | Record |  |
| M07.3 Record lifecycle | Built | Stale records (no address, no device); Orphan CNAMEs; Missing PTR; Check: dynamic record not refreshed within the zone aging intervals, or not queried for a year (stale record) | Record finding | dashboard_19_dns_record_lifecycle |
| M07.4 Propagation and DNSSEC | Not started | Serial consistency across servers; DNSSEC signing status | Zone serial, DNSSEC key | dns_propagation_monitor, dnssec_monitoring |
| M07.5 Query analytics | Not started | Queries per second, top names, error rates | Query metric | dashboard_2_dns_operations_center |

## M08 Network discovery

Finds switches, routers and their neighbours by polling them, read-only, and fills the asset inventory and topology.

- **Group / phase / priority:** Network / P4 / Later
- **Depends on:** M03 Governance, M04 Data integration and connectors, M19 Administration and settings
- **Personas:** Network Engineer, Network Architect
- **Concepts:** Seed-based crawl (breadth-first), LLDP and CDP neighbours, ARP (IP to MAC) and bridge forwarding tables (MAC to port), Routing and interface tables, OUI vendor lookup, Rate limiting and scope fences
- **Network knowledge and standards:** SNMPv3 (RFC 3411-3418), SNMPv2-MIB (RFC 3418), IF-MIB (RFC 2863), IP-MIB (RFC 4293), IP-FORWARD-MIB (RFC 4292), BRIDGE-MIB (RFC 4188) and Q-BRIDGE-MIB (RFC 4363), LLDP-MIB (IEEE 802.1AB), CISCO-CDP-MIB, ENTITY-MIB (RFC 6933), IEEE OUI registry
- **Books:** Essential SNMP (2nd edition); Network Warrior (2nd edition); Network Programmability and Automation (2nd edition); TCP/IP Illustrated, Volume 1 (2nd edition)
- **Prerequisites:** Customer authorization to poll devices; Read-only SNMPv3 users on devices; Network path from a collector to device management IPs; Scope fences (allowed ranges) per customer

**Correlations**

- Switches and routers: SNMPv3 GET/WALK of standard MIBs, optional ICMP reachability; never writes.
- Secrets vault: SNMPv3 credentials per customer from the vault.
- Network asset inventory: Creates and updates devices and interfaces.
- Topology and network explorer: Neighbour tables become topology links.

| Submodule | Stage | Functions | Objects | Stitch screens |
| --- | --- | --- | --- | --- |
| M08.1 Discovery engine | Not started | Seed devices and allowed ranges; Crawl neighbours via LLDP/CDP; Collect interfaces, ARP, MAC tables, routes, inventory; Schedule and throttle | Discovery job, Seed, Scope fence, Collector | discovery_engine_configuration, discovery_pipeline_status |
| M08.2 Discovery rules and classification | Not started | Device type from sysObjectID and OUI; Name patterns to site and role | Classification rule | inventory_settings_discovery_rules |
| M08.3 Correlation with DDI | Not started | ARP entries matched to IPAM addresses; MAC-to-port matched to DHCP reservations; Unknown devices flagged | Correlation |  |

## M09 Network asset inventory

Every device and interface per customer, from DDI data first and discovery later, with location, vendor and lifecycle.

- **Group / phase / priority:** Network / P2 / MVP
- **Depends on:** M04 Data integration and connectors, M05 IPAM, M06 DHCP, M07 DNS
- **Personas:** Network Architect, Network Engineer
- **Concepts:** Asset vs configuration item, MAC/IP/hostname correlation, Site and location hierarchy, Hardware lifecycle (EoS/EoL), Unmanaged asset triage
- **Network knowledge and standards:** IEEE OUI registry, ENTITY-MIB, ITIL 4 service configuration management
- **Books:** Top-Down Network Design (3rd edition); IP Address Management: Principles and Practice
- **Prerequisites:** DDI data loaded (M05-M07); Hierarchy source (extensible attributes, open question)

**Correlations**

- Network discovery: Discovery enriches devices with interfaces and neighbours.
- ServiceNow CMDB: CMDB parity (P5).

| Submodule | Stage | Functions | Objects | Stitch screens |
| --- | --- | --- | --- | --- |
| M09.1 Device list and detail | Built | Devices correlated from fixed addresses, host records, reservations; Device page with IPs, names, leases, site | Device, Interface, MAC address | dashboard_7_device_inventory, overall_inventory_hub |
| M09.2 Locations and sites | Built | Region > Country > State > City > Site tree per customer, built after every import from platform attributes; Attribute names mapped to location levels: Infoblox extensible attributes, Universal DDI tags, Microsoft IPAM custom fields, CMDB and discovery fields; defaults plus per-customer names (Administration > Location attributes); Networks inherit missing levels from the closest container; devices take their own site, else the site of their management subnet; Automatic cross-reference per site: networks, VLANs, DHCP ranges, options, fixed addresses, reservations, leases, devices and interfaces; Checks: site attributes that disagree between platforms, devices declaring another site than their subnet; Site drill-down screen and the Sites and locations report (Excel, Word, CSV, HTML), filtered by grants | Site, Location attribute name, VLAN | location_hierarchy_explorer |
| M09.3 Vendors and lifecycle | Designed | Manufacturer distribution; End-of-sale and end-of-life tracking | Manufacturer, Model, Lifecycle date | global_manufacturer_map, hardware_lifecycle_tracker |
| M09.4 Unmanaged asset triage | Not started | Devices seen but not registered; Assign owner or mark as known | Triage item | unmanaged_asset_triage, global_asset_aware_intelligence |

## M10 Topology and network explorer

Layer 2 and layer 3 maps from discovery and IPAM: who connects to whom, VLANs, VRFs and sites on a map.

- **Group / phase / priority:** Network / P4 / Later
- **Depends on:** M08 Network discovery, M09 Network asset inventory
- **Personas:** Network Architect
- **Concepts:** L2 vs L3 topology, VLAN and VRF segmentation, Graph layout, Geographic view
- **Network knowledge and standards:** IEEE 802.1Q VLANs, IEEE 802.1AB LLDP, VRF-lite and MPLS L3VPN basics
- **Books:** Network Warrior (2nd edition); Computer Networking Problems and Solutions; Top-Down Network Design (3rd edition)
- **Prerequisites:** Discovery (M08)

**Correlations**

- IPAM: Subnets and VRFs label L3 links.

| Submodule | Stage | Functions | Objects | Stitch screens |
| --- | --- | --- | --- | --- |
| M10.1 L2/L3 topology map | Not started | Neighbour graph per site; Filter by VLAN or VRF | Link, VLAN, VRF | dashboard_17_network_topology_visualizer, netview_topology_visualizer, vlan_vrf_topology |
| M10.2 Network explorer | Not started | Browse customer > site > device > interface; Path between two addresses | Path | global_network_explorer, global_network_explorer_enriched, global_network_explorer_with_map_detail, unified_network_intelligence, visual_path_analysis |
| M10.3 Geographic view | Not started | Sites on a world map; Health and alerts per site | Site coordinates | dashboard_13_geographic_network_view |

## M11 Network planning and architecture

Tools for architects to plan new sites and networks from free space: calculator, VLSM planner, site templates and capacity forecasts. Plans are stored and exported, not pushed to platforms in v1.

- **Group / phase / priority:** Network / P2 / MVP
- **Depends on:** M05 IPAM, M09 Network asset inventory
- **Personas:** Network Architect, DDI Architect
- **Concepts:** Top-down network design, Hierarchical addressing and summarization, VLSM, Address plan templates, Capacity forecasting (trend, seasonality), What-if scenarios, Prefix trie, Buddy allocation, Nibble boundaries (IPv6)
- **Network knowledge and standards:** RFC 4632 CIDR, RFC 1918, RFC 6177 IPv6 end-site, Linear regression and Holt-Winters basics
- **Books:** Top-Down Network Design (3rd edition); IP Address Management: Principles and Practice; IPv6 Address Planning; Computer Networking Problems and Solutions
- **Prerequisites:** IPAM data (M05); Site hierarchy (M09.2)

**Correlations**

- Reports and compliance: Plans export as reports for approval.
- Write-back and automation (v2): In v2 an approved plan becomes a change request.
- Write-back and automation (v2): Change sets from plans are the input of write-back adapters.

| Submodule | Stage | Functions | Objects | Stitch screens |
| --- | --- | --- | --- | --- |
| M11.1 Subnet calculator and VLSM planner | Built | IPv4 and IPv6 in one tool (IPv6 nibble-aligned prefixes /48, /52, /56, /60, /64); Divide/join tree like the Visual Subnet Calculator; Best-fit allocation: smallest free aligned block for each request, largest first (VLSM), minimizing fragmentation; Prefix tree of the customer's real free space across all views and platforms; Summarization check: plan stays aggregatable per site and region; Hosts per subnet, mask, wildcard, first/last host, broadcast (IPv4); interface-ID space (IPv6) | Plan, Planned subnet | dashboard_20_subnet_calculator_planner, subnet_planner_calculator_with_tooltips |
| M11.2 Site and network builder | Not started | Templates (user, voice, Wi-Fi, servers, management) per site size; Allocate a site block from the customer supernet; Export the plan for approval | Site template, Site plan |  |
| M11.3 Capacity forecasting | Built | Straight-line trend of addresses in use over the last 90 days per subnet, site and company; Days until the company's warning and critical thresholds; Sites and subnets that fill first | Forecast | dashboard_4_ipam_capacity_planning, ipam_capacity_forecasting, dns_resource_planning_forecasting |
| M11.4 Plan-to-change interface (prepares M22) | Specified | Every saved plan produces a vendor-neutral change set (create subnet, range, reservation, zone); Change set exported in v1; consumed by M22 adapters in v2; Validation against the platform's rules before export | Change set, Change item |  |

## M12 Overview and analytics dashboards

Executive, architect and operations views that give the best possible picture of each customer's DDI and network state, with freshness, trends and drill-down into the modules.

- **Group / phase / priority:** Insight / P2 / MVP
- **Depends on:** M05 IPAM, M06 DHCP, M07 DNS, M09 Network asset inventory
- **Personas:** Network Architect
- **Concepts:** KPI design, Drill-down, Data freshness labels, Comparisons across customers
- **Network knowledge and standards:** Dashboard design principles
- **Books:** Information Dashboard Design (2nd edition); Storytelling with Data
- **Prerequisites:** Module data (M05-M09)

**Correlations**

- Power BI: Optional feed of the same aggregates to Power BI (replaces DDI_Tool_2.pbix).

| Submodule | Stage | Functions | Objects | Stitch screens |
| --- | --- | --- | --- | --- |
| M12.1 Executive overview | Built | KPI cards per customer; Capacity watchlist; Recent changes; Data freshness per platform on every card; Top risks: exhaustion, conflicts, stale records, unreachable connectors; Trend arrows from snapshots (7 and 30 days) | KPI | dashboard_1_executive_overview |
| M12.2 Cross-company insights | Built | Companies side by side: sites, subnets, IPv4 in use, full subnets, time until full, findings, alerts, devices down, leases, last import; Numbers only for the modules the person is granted per company | Customer KPI | dashboard_3_cross_company_comparison |
| M12.3 Capacity summary | Built | Daily utilisation history per subnet, DHCP range, site and company; Trend on the executive dashboard; Capacity forecast (M11.3) | Capacity item | dashboard_10_capacity_summary |
| M12.4 Custom and mobile dashboards | Not started | Personal widget board; Mobile on-call view | Widget | dashboard_25_custom_metrics_dashboard, dashboard_24_mobile_operations_dashboard, dashboard_24_mobile_operations_desktop_view, dashboard_4_resource_distribution |

## M13 Reports and compliance

Report library, scheduled delivery and exports so every dashboard can become a document for decisions.

- **Group / phase / priority:** Insight / P3 / MVP
- **Depends on:** M12 Overview and analytics dashboards
- **Personas:** Network Architect, DDI Architect
- **Concepts:** Report templates, Scheduling, Evidence for audits, Compliance frameworks mapping
- **Network knowledge and standards:** ISO/IEC 27001:2022, SOC 2 trust services criteria, PCI DSS 4.0 network segmentation requirements
- **Books:** Storytelling with Data
- **Prerequisites:** Overview data (M12); Email channel (M14)

**Correlations**

- Email (SMTP): Scheduled reports by email.
- Power BI: Dataset export.

| Submodule | Stage | Functions | Objects | Stitch screens |
| --- | --- | --- | --- | --- |
| M13.1 Report library and exports | Built | CSV and Excel (.xlsx) export from every table (filtered rows, or the selected rows); Seven ready-made reports: executive summary, subnet inventory, issues and conflicts, devices and lifecycle, DNS zones, open alerts, managed data per company; Sites and locations report, and DHCP scopes, options and leases report; Report export to Excel (summary sheet plus one sheet per table), Word (.docx), CSV and HTML; Reports and exports contain only the companies and modules the user is granted; CSV cells are protected against formula injection; PDF: print the HTML report from the browser (native PDF later); Plan export (M11) when plans are built | Report template, Report run |  |
| M13.2 Scheduled reports | Not started | Daily, weekly, monthly schedules; Recipients from governance | Schedule |  |
| M13.3 Compliance reports | Not started | Framework mapping; Evidence packs | Control, Evidence | dashboard_11_compliance_reporting, security_compliance_audit, dns_compliance_audit_monitor, inventory_compliance_audit |

## M14 Alerts and notifications

Rules that turn capacity, conflict and sync problems into alerts and notify the right team.

- **Group / phase / priority:** Insight / P3 / MVP
- **Depends on:** M03 Governance, M05 IPAM, M06 DHCP, M07 DNS
- **Personas:** Network Engineer
- **Concepts:** Thresholds and hysteresis, Severity, Acknowledge and resolve, Routing by governance, Alert fatigue
- **Network knowledge and standards:** SRE alerting practice
- **Books:** Site Reliability Engineering
- **Prerequisites:** Snapshots (M04.4); Governance teams (M03.2)

**Correlations**

- Email (SMTP): SMTP notifications.
- Microsoft Teams: Microsoft Teams webhook.
- ServiceNow CMDB: Optional incident creation (P5).
- Alert mailboxes: Microsoft Graph or IMAP read-only access to alert mailboxes.
- Serval (ticketing): Import alerts and incidents raised in Serval.

| Submodule | Stage | Functions | Objects | Stitch screens |
| --- | --- | --- | --- | --- |
| M14.1 Alert rules | Built | Capacity 70/85/90%; New conflict; Connector failure; Stale data | Alert rule | dashboard_12_alert_management |
| M14.2 Alert feed | Built | Open alerts per customer; Acknowledge, resolve, comment | Alert | dashboard_9_global_alert_feed, incident_triage_center |
| M14.3 Channels | Not started | Email, Teams; Per-team routing | Channel | notification_prefixes_alerts |
| M14.4 Alert intake from mailboxes and Serval | Specified | Read alert emails from monitored mailboxes (Microsoft Graph or IMAP, read-only); Parse sender, subject and body with rules (regular expressions) into alerts; Import alerts raised in Serval; De-duplicate and link to customer, device or subnet | Mailbox, Parsing rule, Imported alert | dashboard_9_global_alert_feed |

## M15 Security posture

DDI-related security signals: rogue DHCP, unknown devices, DNSSEC gaps, risky records, threat feeds.

- **Group / phase / priority:** Insight / P5 / Later
- **Depends on:** M06 DHCP, M07 DNS, M08 Network discovery, M09 Network asset inventory
- **Personas:** Security Specialist, Security Engineer, DDI Architect
- **Concepts:** Rogue DHCP detection, Unknown device detection, DNS-based threats (DGA, tunnelling), Response policy zones, Risk scoring
- **Network knowledge and standards:** RFC 4033-4035 DNSSEC, Response Policy Zones, MITRE ATT&CK T1071.004 (DNS)
- **Books:** DNSSEC Mastery (2nd edition); Practical Packet Analysis (3rd edition)
- **Prerequisites:** Discovery and lease data

**Correlations**

- SIEM (Splunk, Elastic): Export findings to Splunk or Elastic.
- Infoblox Threat Defense: Read DNS security events and RPZ hits from Infoblox Threat Defense.
- MISP / OpenCTI: Indicators from MISP or OpenCTI to match DNS names and IPs.

| Submodule | Stage | Functions | Objects | Stitch screens |
| --- | --- | --- | --- | --- |
| M15.1 Security posture | Not started | Findings by severity; Trend | Finding | security_posture_overview, dashboard_5_network_security_overview, asset_risk_scoring_center |
| M15.2 Rogue and unknown devices | Not started | DHCP servers not in inventory; Devices with no owner | Finding | rogue_device_detection, anomaly_heatmap |
| M15.3 Threat intelligence and hardening | Not started | Domain reputation feeds; Protocol hardening checks | Indicator | threat_intelligence_feed, dns_security_threat_intel, protocol_hardening |
| M15.4 Security tool integration research | Specified | Evaluate SIEM, SOAR, threat-intelligence and DNS security tools for integration; Shortlist: Microsoft Sentinel, Splunk, Elastic Security, Wazuh, MISP, OpenCTI, Infoblox Threat Defense; Define the events SyNECC sends and receives | Integration candidate |  |

## M16 Audit

Immutable record of logins, governance changes, imports and every data change detected between snapshots.

- **Group / phase / priority:** Insight / P2 / MVP
- **Depends on:** M02 Identity and access, M03 Governance, M04 Data integration and connectors
- **Personas:** DDI Architect
- **Concepts:** Append-only log, Before/after diff, Retention (7 years), Who, what, when, where, Columnar storage, Log template mining, Streaming decompression, Regular expressions (RE2, linear time)
- **Network knowledge and standards:** ISO/IEC 27001:2022 A.8.15 logging, NIST SP 800-92 log management, RFC 5424 syslog, RFC 3164 BSD syslog, RFC 5425 syslog over TLS, RFC 1952 gzip
- **Books:** Designing Data-Intensive Applications
- **Prerequisites:** Snapshots (M04.4); Identity events (M02)

**Correlations**

- SIEM (Splunk, Elastic): Stream or export audit events (P5).
- Syslog sources: Syslog relays and devices send to the SyNECC collector.

| Submodule | Stage | Functions | Objects | Stitch screens |
| --- | --- | --- | --- | --- |
| M16.1 Change log | Built | Filter by customer, module, object, import run; Before/after diff; Inventory change log per import (created, changed, removed) filtered by module grants | Audit event, Change | dashboard_6_audit_change_management, configuration_change_audit |
| M16.2 Access audit | Designed | Sign-in (once per identity-provider session) and sign-out recorded in the audit log (built); Logins, failures, MFA events; Who viewed which customer | Access event | user_access_audit, access_control_audit |
| M16.3 Domain audits and summary | Not started | Saved filters for DNS, DHCP, IPAM, policy, infra; SIEM export | Saved filter | dns_record_audit, dhcp_scope_audit, ipam_allocation_audit, policy_changes_audit, system_infra_audit, global_audit_summary, dashboard_23_user_activity_dashboard, dashboard_8_user_activity, audit_policy_manager |
| M16.4 Syslog ingestion at scale | Specified | Receive syslog (RFC 5424 / RFC 3164) over UDP, TCP and TLS; Target throughput of millions of rows per second with horizontal scaling; Store in a columnar log database partitioned by customer and day; Retention and down-sampling policies | Log source, Log event, Partition | global_audit_summary |
| M16.5 Log analytics, patterns and regex filters | Specified | Regular-expression filters and saved searches; Automatic pattern (template) mining to group millions of lines; Drop or mask rows by rule before storage; Scheduled log reports | Filter, Pattern, Log report | policy_changes_audit |
| M16.6 Support bundle and archive analyzer | Specified | Upload .gz, .tar.gz or .zip support bundles; Stream-extract text logs with millions of lines without loading them in memory; Parse into the log database with the bundle's device and date; Keep history to compare bundles over time | Support bundle, Extracted file, Log event | system_infra_audit |

## M17 Performance and service monitoring

Service health of DNS and DHCP (latency, DORA time, availability, SLA) once a telemetry source exists.

- **Group / phase / priority:** Insight / P5 / Later
- **Depends on:** M04 Data integration and connectors
- **Personas:** Network Engineer
- **Concepts:** SLI, SLO, SLA, Percentiles (p50/p95/p99), Synthetic checks
- **Network knowledge and standards:** SRE golden signals
- **Books:** Site Reliability Engineering
- **Prerequisites:** A telemetry source (not in the current sources)

**Correlations**

- Monitoring platform (to choose): Read metrics from the customer's monitoring platform (to be chosen).
- PRTG Network Monitor: PRTG API (read-only API token): devices, sensors, status, history.

| Submodule | Stage | Functions | Objects | Stitch screens |
| --- | --- | --- | --- | --- |
| M17.1 Service performance | Not started | DNS latency, DHCP DORA time; Throughput | Metric | dashboard_8_performance_analytics, overall_performance_center, dns_latency_analytics, dhcp_dora_speed_monitor, dhcp_performance_analytics, global_dns_performance_analytics, dns_traffic_analytics_insights, network_traffic_volume_analytics, global_pop_response_matrix |
| M17.2 Availability and SLA | Not started | Uptime per service; SLA reports | SLA | dashboard_5_sla_compliance_monitor, system_uptime_sla_compliance, uptime_sla_compliance, dashboard_7_availability_heatmap, dashboard_2_global_node_health |
| M17.3 Platform resources and forecasts | Not started | SyNECC's own resource use; AI forecasts | Metric | resource_utilization_matrix, database_performance_insights, api_throughput_health, performance_forecasts_ai_insights |
| M17.4 PRTG integration | Specified | Read devices, sensors and status from PRTG through its API (read-only token); Link PRTG devices and sensors to SyNECC devices and subnets; Show availability and bandwidth beside DDI data | PRTG probe, PRTG device, Sensor | overall_performance_center |

## M18 Network tools

On-demand diagnostics from a collector: ping, traceroute, path checks, config drift and synthetic tests. High-risk tools need a separate security approval.

- **Group / phase / priority:** Network / P5 / Gated
- **Depends on:** M03 Governance, M08 Network discovery
- **Personas:** Network Engineer
- **Concepts:** ICMP and traceroute, Path MTU, Configuration drift, Synthetic transactions, Least-privilege tooling
- **Network knowledge and standards:** RFC 792 ICMP, RFC 1393 traceroute, BGP basics (RFC 4271), RFC 1034 iterative resolution, RFC 7766 DNS over TCP, RFC 8484 DoH
- **Books:** TCP/IP Illustrated, Volume 1 (2nd edition); Practical Packet Analysis (3rd edition); Computer Networking Problems and Solutions
- **Prerequisites:** Collector deployed per customer; Security approval per tool

**Correlations**

- Switches and routers: ICMP, UDP/TCP probes and read-only SNMP from a collector inside the customer network.

| Submodule | Stage | Functions | Objects | Stitch screens |
| --- | --- | --- | --- | --- |
| M18.1 Ping, trace and path | Not started | Ping and traceroute from a collector; Path visualization | Probe run | global_ping_trace, visual_path_analysis, bandwidth_speed_test |
| M18.2 Drift and synthetic checks | Not started | Config drift between devices; Synthetic DNS/HTTP checks; BGP reachability | Check | network_drift_detector, synthetic_monitor, global_bgp_monitor |
| M18.3 High-risk tools | Not started | Port scan; Packet capture; Protocol analyzer; Remote CLI | Session | port_scanner_service_mapper, interactive_packet_capture, protocol_analyzer, remote_cli_terminal |
| M18.4 DNS resolution path tracer | Specified | Visual 'dig +trace': root, TLD and authoritative servers for a name; Each hop with server, IP, response time, referral and DNSSEC status; Compare internal vs external resolution (views); Run from SyNECC or from a customer collector | Trace run, Hop | dns_propagation_monitor |

## M19 Administration and settings

Operating SyNECC itself: imports, retention, backup, system health, search index and global defaults.

- **Group / phase / priority:** Platform / P1 / MVP
- **Depends on:** M02 Identity and access
- **Personas:** Network Engineer
- **Concepts:** Data retention, Backup and restore, Health checks, Configuration as data
- **Network knowledge and standards:** PostgreSQL backup (pg_dump, PITR)
- **Books:** Site Reliability Engineering
- **Prerequisites:** Hosting decision for backups

**Correlations**

- PostgreSQL: Backups and retention jobs.
- NVD and CISA KEV: NVD CVE API and CISA KEV catalogue for advisories.
- Vendor security advisories: Vendor security advisories (for example Cisco PSIRT openVuln API, Infoblox advisories).

| Submodule | Stage | Functions | Objects | Stitch screens |
| --- | --- | --- | --- | --- |
| M19.1 Imports and connector admin | Built | Data sources hub per company: connectors with status, last and next run, Test and Run now, freshness of every source, latest imports; Imports and changes screen with per-run counts and import errors (administrators); Manual upload of exports from the browser (later, needs the Staging decision) | Import run |  |
| M19.2 Retention and backup | Built | Retention days per history table (change log, resolved findings, import errors, utilisation history, import runs, resolved alerts), applied daily by the worker; the audit trail is never purged; Backup script (pg_dump, keeps the newest N) and restore check into a temporary database; Production backups by the hosting platform once hosting is decided | Retention policy, Backup | data_retention_lifecycle, backup_recovery_control, dashboard_22_backup_recovery_status |
| M19.3 System health and defaults | Built | Worker heartbeat, connectors failed and overdue, imports in 24 hours (failed, partial), last import; Database size and version, schema migrations, API uptime and database round trip; Platform defaults: utilisation thresholds for new companies, interval of new connectors | Setting | system_health_diagnostics, ipam_global_defaults, global_security_settings, search_index_configuration |
| M19.4 Not applicable to SyNECC | Not started | DNS and DHCP engine parameters belong to the platforms, not SyNECC |  | dns_global_parameters, dhcp_engine_settings |
| M19.5 Device licence and software lifecycle | Built | Models with end of support and software versions in use; Licences and support contracts expired or expiring within 60 days; Vulnerability news per version with the security feeds (M15, later) | Licence, Software version, Update, Advisory | license_tracking_center, hardware_lifecycle_tracker |

## M20 Documentation and help

This catalogue, the module panel, the indexed in-app help and the user guide, updated with every module change.

- **Group / phase / priority:** Platform / P0 / MVP
- **Depends on:** none
- **Personas:** DDI Architect, Network Architect, Network Engineer
- **Concepts:** Docs as code, Single source of truth for module data, Indexed help and glossary
- **Network knowledge and standards:** Diátaxis documentation framework (tutorials, how-to, reference, explanation)
- **Books:** Docs Like Code (2nd edition)
- **Prerequisites:** None

**Correlations**

- Platform shell and experience: Context help from every screen.

| Submodule | Stage | Functions | Objects | Stitch screens |
| --- | --- | --- | --- | --- |
| M20.1 Module catalogue and panel | Built | synecc-catalog.json as the source; HTML panel: overview, modules, tree view, application map, catalogue table, screens, knowledge, help, user guide, presentation | Catalogue entry |  |
| M20.2 Indexed help | Built | Help entry per submodule; A-Z glossary; Search | Help entry, Glossary term |  |
| M20.3 User and admin guides | Specified | User guide page per module generated from the catalogue, then extended by hand; Admin guide; Release notes | Guide page |  |
| M20.4 Presentation mode | Built | Slides generated from the catalogue: system overview and one slide per module; Always current with the build stage; Present full screen from the panel | Slide |  |

## M21 Public API and data feeds

Read-only REST API and data feeds so other tools (Power BI, scripts, CMDB) can use SyNECC data under the same governance.

- **Group / phase / priority:** Data / P3 / Later
- **Depends on:** M02 Identity and access, M03 Governance
- **Personas:** Network Engineer
- **Concepts:** API keys and scopes, Rate limiting, OpenAPI
- **Network knowledge and standards:** OpenAPI 3.1, RFC 6750 bearer tokens
- **Books:** OAuth 2 in Action
- **Prerequisites:** Governance scopes

**Correlations**

- Power BI: OData or CSV feed.

| Submodule | Stage | Functions | Objects | Stitch screens |
| --- | --- | --- | --- | --- |
| M21.1 REST API | Not started | Read endpoints per module; Service accounts with grants | API key | global_api_key_vault, dashboard_21_api_usage_analytics, dns_api_usage_developer_metrics |

## M22 Write-back and automation (v2)

Controlled changes back to DDI platforms: requests, approvals, change tickets and execution, after v1 is stable.

- **Group / phase / priority:** Data / P6 / v2
- **Depends on:** M03 Governance, M04 Data integration and connectors, M11 Network planning and architecture, M16 Audit
- **Personas:** DDI Architect
- **Concepts:** Change management, Four-eyes approval, Idempotent provisioning, Rollback
- **Network knowledge and standards:** ITIL 4 change enablement
- **Books:** Network Programmability and Automation (2nd edition)
- **Prerequisites:** v1 in production; Customer agreement for writes

**Correlations**

- Infoblox NIOS: WAPI writes with approval.
- Microsoft DHCP: PowerShell writes with approval.
- ServiceNow CMDB: Change request per approved plan.

| Submodule | Stage | Functions | Objects | Stitch screens |
| --- | --- | --- | --- | --- |
| M22.1 IP and network request portal | Not started | Request an address or subnet; Approval workflow | Request | dashboard_18_ip_address_request_portal |

## M23 ITSM and ticketing integration (Serval)

Connects SyNECC to the Serval ticket tool: read tickets and alerts linked to customers, devices and subnets; later open tickets from SyNECC alerts and plans.

- **Group / phase / priority:** Data / P3 / MVP
- **Depends on:** M03 Governance, M04 Data integration and connectors
- **Personas:** Network Engineer, DDI Architect
- **Concepts:** Incident and change records, Correlation by customer, device and subnet, Bidirectional links (v2)
- **Network knowledge and standards:** ITIL 4 incident and change management
- **Books:** Site Reliability Engineering
- **Prerequisites:** Serval API access and documentation; Governance customers mapped to Serval accounts

**Correlations**

- Serval (ticketing): Serval public REST API (public.api.serval.com, bearer token, OpenAPI v2) and webhooks: read tickets in v1; POST /v2/tickets to create tickets in v2.
- Alerts and notifications: Serval alerts become SyNECC alerts.
- Write-back and automation (v2): Approved plans open change tickets in v2.

| Submodule | Stage | Functions | Objects | Stitch screens |
| --- | --- | --- | --- | --- |
| M23.1 Serval connector | Specified | Read tickets and alerts; Map Serval accounts to SyNECC customers | Ticket, Ticket link | incident_triage_center |
| M23.2 Ticket context in SyNECC | Not started | Show open tickets on device, subnet and zone pages; Ticket history per customer | Ticket link |  |
| M23.3 Ticket creation (v2) | Not started | Open a Serval ticket from an alert or plan | Ticket request |  |

## M24 Capacity and data volume

Shows how much data SyNECC manages: every table with its object and record count, and a consolidated report of managed objects per company for network engineers and administrators.

- **Group / phase / priority:** Platform / P1 / MVP
- **Depends on:** M03 Governance, M04 Data integration and connectors
- **Personas:** Network Engineer, Network Architect, DDI Architect
- **Concepts:** Capacity planning, Data volume per tenant, Licence object counting (Infoblox managed objects), Storage growth, Row-level security on aggregates
- **Network knowledge and standards:** PostgreSQL statistics (pg_total_relation_size, pg_stat_user_tables), Infoblox licensing by managed objects (DDI objects)
- **Books:** 
- **Prerequisites:** Inventory tables (M04, done); Governance grants (M03, done)

**Correlations**

- Administration and settings: Administration menu entry 'Capacity and data volume' for network engineers and administrators.
- Documentation and help: The Build Panel 'Capacity' tab lists every table, its module, object and record count from the latest snapshot.
- Reports and compliance: The per-company report exports to CSV now, Word and HTML with the report engine.

| Submodule | Stage | Functions | Objects | Stitch screens |
| --- | --- | --- | --- | --- |
| M24.1 Data model and table inventory | Built | Every database table with its module, object, record count and size; Build Panel Capacity tab generated from the Dev database (synthetic data); Catalogue check: every table is documented | Table, Object type, Record count |  |
| M24.2 Managed data per company | Built | One row per company: subnets (IPv4, IPv6), containers, DHCP ranges, addresses, reservations, DNS records by type, zones, sources, last import, people and active grants; Totals across all companies; Counts only for modules the viewer is granted; administrators see every company; Export to CSV | Capacity report, Company totals |  |
| M24.3 Growth, thresholds and licence counting | Specified | Daily snapshot of counts to show growth; Thresholds and alerts when a company or table grows past a limit; Count Infoblox licensed DDI objects per company | Capacity snapshot, Threshold |  |

## M25 Assistant and guided learning

Teach SyNECC inside SyNECC: guided walk-throughs on the real screens, video tutorials recorded from the same scripts, and an assistant that offers them when someone struggles.

- **Group / phase / priority:** Platform / P3 / MVP
- **Depends on:** M20 Documentation and help, M01 Platform shell and experience
- **Personas:** DDI Architect, Network Architect
- **Concepts:** Tour script (single source for walk-through and video), Friction signals (repeated clicks, empty searches, abandoned records, hesitation), Captions (WebVTT)
- **Network knowledge and standards:** Diátaxis documentation framework (tutorials, how-to, reference, explanation)
- **Books:** Docs Like Code (2nd edition)
- **Prerequisites:** Help and guides (M20)

**Correlations**

- Documentation and help: Tours and videos appear in the help drawer (F1) and the Help centre.
- Platform shell and experience: Stable data-tour targets on the shell, grid and drawer.

| Submodule | Stage | Functions | Objects | Stitch screens |
| --- | --- | --- | --- | --- |
| M25.1 Guided walk-throughs | Built | 10 tour scripts for the main tasks, each step on a stable data-tour target (a test checks every target exists); Played on the real screen with Driver.js (MIT): Next, Back, Esc; actions such as opening a record run automatically; Show me in the help drawer (F1), the Learn SyNECC screen and the assistant; done tours remembered in the browser | Tour script, Tour step |  |
| M25.2 Video tutorials | Built | pnpm run tutorials:record plays every demo tour in the Dev app with the installed Edge or Chrome and writes a WebM video and WebVTT captions per tour (no download, no ffmpeg); Recorded on synthetic demo data only, so no customer data appears; Videos open in Learn SyNECC, the help drawer and from the assistant; captions on by default; Voice-over and Portuguese captions later, on Roberto's decision | Video tutorial, Caption track |  |
| M25.3 Assistant | Built | Difficulty signals in the browser: 3 clicks on the same element within 1.5 s, a search with no result, a record closed without saving, Help opened, 45 s without action on a new screen; Suggests the matching walk-through or video, one at a time and at most every 3 minutes; Not now and Don't suggest this again; Turned off in the profile menu; nothing is sent to or stored on the server (per-person progress waits for Roberto's decision) | Difficulty signal, Suggestion |  |
