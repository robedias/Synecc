# SyNECC help index

Generated from `docs/catalog/synecc-catalog.json`. Do not edit by hand.


## A

- **Access audit** (M16.2 Audit): Audit > Access.
- **Access grant** (Glossary): Role plus module scope given to a team or person on one customer.
- **Access matrix** (M03.3 Governance): Governance > Access matrix. Pick a team or person, a customer, a role and the modules. Use Preview to see exactly what that person will see.
- **Access review** (M03.4 Governance): Governance > Access > Access review (platform administrators): pick a company, revoke what is not needed, then record the review.
- **Address inventory** (M05.3 IPAM): Open DDI Operations > IPAM > IP addresses. One row per address across every platform: IPAM or DHCP record, MAC, DNS names both ways, owning device, subnet and findings. The search box above the grid searches all addresses on the server (address prefix, host name or MAC).
- **Alert feed** (M14.2 Alerts and notifications): The bell in the top bar shows open alerts of the selected company. Security and Logs > Alerts > Alert inbox lists them; open one to acknowledge, resolve or comment. Alerts resolve automatically when the condition disappears.
- **Alert intake from mailboxes and Serval** (M14.4 Alerts and notifications): Alerts > Sources. Add a mailbox or the Serval connector; parsing rules turn messages into alerts on the right customer.
- **Alert rules** (M14.1 Alerts and notifications): Open Security and Logs > Alerts > Alert rules (administrators change them). Default rules: subnet 90% full, critical findings (IP conflict, licence expired, device down), connector failed, data older than 48 hours.
- **App shell and navigation** (M01.1 Platform shell and experience): Open the grid icon at the top left to switch module. Pin a screen with the star next to it in the sidebar. Collapse the sidebar with the button at its bottom; hover an icon to see its submenu.
- **ARP table** (Glossary): A router's list of IP-to-MAC pairs.
- **Assistant** (M25.3 Assistant and guided learning): The assistant appears at the bottom right when something seems hard. Turn it off in the profile menu (person icon) > Assistant suggestions.
- **Availability and SLA** (M17.2 Performance and service monitoring): Later.

## B

- **Bridge forwarding table** (Glossary): A switch's list of MAC-to-port pairs.

## C

- **Capacity forecasting** (M11.3 Network planning and architecture): Planning > Addressing > Capacity forecast.
- **Capacity summary** (M12.3 Overview and analytics dashboards): Executive dashboard (trend) and Planning > Addressing > Capacity forecast.
- **Change log** (M16.1 Audit): Audit > Changes. Open an event to see exactly what changed.
- **Change set** (Glossary): Vendor-neutral list of changes produced by a plan; applied by write-back in version 2.
- **Channels** (M14.3 Alerts and notifications): Admin > Notifications.
- **CIDR** (Glossary): Classless addressing: a block written as address/prefix, for example 10.20.0.0/16.
- **CMDB connector (read-only)** (M04.6 Data integration and connectors): Network Assets > Inventory > CMDB items. Connect the CMDB under Administration > Integration > Connectors (CMDB CSV drop folder or ServiceNow).
- **Collector** (Glossary): Small SyNECC agent inside a customer network that runs discovery and probes.
- **Compliance reports** (M13.3 Reports and compliance): Later.
- **Connector framework** (M04.1 Data integration and connectors): Open Administration > Integration > Connectors. Add one connector per platform of a company (Infoblox NIOS WAPI, Infoblox Universal DDI API key, or a Microsoft collector drop folder), then Test connection and Run now. The worker reads each one on its schedule; nothing is ever written to the platforms.
- **Correlation with DDI** (M08.3 Network discovery): Shows which discovered devices have no DNS name or reservation, and the reverse.
- **Credentials** (M04.5 Data integration and connectors): Credentials are stored in the vault; SyNECC shows only who set them and when.
- **Cross-company insights** (M12.2 Overview and analytics dashboards): DDI Operations > Overview > Company comparison.
- **Custom and mobile dashboards** (M12.4 Overview and analytics dashboards): Later.
- **Customers and onboarding** (M03.1 Governance): Governance > Customers > New customer. The onboarding checklist shows what is still missing before data appears.

## D

- **Data model and table inventory** (M24.1 Capacity and data volume): Open the Build Panel, tab Capacity, to see every table, the object it stores and how many records it holds.
- **DDI** (Glossary): DNS, DHCP and IP address management, managed together.
- **Device licence and software lifecycle** (M19.5 Administration and settings): Network Assets > Lifecycle > Licences and software.
- **Device list and detail** (M09.1 Network asset inventory): Devices > List. Each device shows the addresses, DNS names and reservations linked to it.
- **DHCP overview and pool utilization** (M06.1 DHCP): DHCP > Overview shows pools by utilization; click a pool for its addresses.
- **Discovery engine** (M08.1 Network discovery): Discovery > Jobs. Give one seed switch or router and the allowed ranges; the job follows neighbours and stops at the fence.
- **Discovery rules and classification** (M08.2 Network discovery): Rules turn raw device data into type, site and role.
- **DNS resolution path tracer** (M18.4 Network tools): Tools > DNS trace. Type a name and SyNECC draws every server the query passes through, with times.
- **DNS view** (Glossary): A separate answer set for the same zone (split horizon).
- **Domain audits and summary** (M16.3 Audit): Later as saved filters of the one audit log.
- **DORA** (Glossary): Discover, Offer, Request, Acknowledge: the DHCP lease exchange.
- **Drift and synthetic checks** (M18.2 Network tools): Gated.

## E

- **Exclusion** (Glossary): Addresses inside a scope the DHCP server must not lease.
- **Executive overview** (M12.1 Overview and analytics dashboards): Home. Each card opens its module filtered to the problem.

## F

- **Failover and conflicts** (M06.4 DHCP): DHCP > Servers and failover lists every DHCP and DNS server with its failover partner and state, ranges served and active leases.

## G

- **Geographic view** (M10.3 Topology and network explorer): Sites need coordinates (from governance or CMDB).
- **Global search** (M01.3 Platform shell and experience): Press Ctrl+K anywhere and type an address (10.1.2.3), a prefix (10.1.0.0/16), a MAC (aa:bb:cc:dd:ee:ff), or part of a name; pick a result to open it.
- **Growth, thresholds and licence counting** (M24.3 Capacity and data volume): Planned: trends and thresholds for managed data per company.
- **Guided walk-throughs** (M25.1 Assistant and guided learning): Administration > Help > Learn SyNECC, or F1 on any screen, then Show me. Esc stops a walk-through.

## H

- **High-risk tools** (M18.3 Network tools): Not planned without a dedicated security review and customer consent.

## I

- **Imports and connector admin** (M19.1 Administration and settings): DDI Operations > Overview > Data sources shows where the company's data comes from; add or change connectors under Administration > Integration > Connectors.
- **Indexed help** (M20.2 Documentation and help): Press F1 or the ? button on any screen to see its help and search all topics. Administration > Help > Help centre lists every topic by module and says whether it is available yet.
- **Infoblox importer** (M04.2 Data integration and connectors): Upload an Infoblox CSV export in Admin > Imports, or schedule the WAPI connector.
- **Infoblox Universal DDI (CSP) connector** (M04.7 Data integration and connectors): Admin > Connectors > Infoblox Universal DDI. Paste a read-only API key from the CSP portal; SyNECC reads IP spaces, subnets, ranges, zones and records.
- **IP and network request portal** (M22.1 Write-back and automation (v2)): v2.
- **IPAM dashboard** (M05.1 IPAM): IPAM > Dashboard shows the customer's whole address space and where it is running out.
- **IPv6 and VLAN views** (M05.6 IPAM): IPAM > VLANs and IPAM > IPv6 prefixes.

## K

- **Keycloak security evaluation and hardening** (M02.4 Identity and access): Shows the result of the identity security review and the hardening controls in force.

## L

- **L2/L3 topology map** (M10.1 Topology and network explorer): Topology > Map. Click a device to see its neighbours and interfaces.
- **Lease and client insight** (M06.5 DHCP): DHCP > Leases. Search on the server by address, host name or MAC, and filter by state.
- **LLDP / CDP** (Glossary): Protocols where devices announce themselves to neighbours; discovery follows them.
- **Locations and sites** (M09.2 Network asset inventory): IPAM > Sites and locations. Open a region, country, state or city in the tree to compare its sites, or open a site to see its networks, VLANs, DHCP ranges and options, fixed addresses, leases, devices, interfaces and findings. Location comes from the platforms' attributes; administrators map attribute names under Administration > Integration > Location attributes.
- **Log analytics, patterns and regex filters** (M16.5 Audit): Audit > Log analytics. Write a regular expression or pick a detected pattern; save it as a filter or a report.
- **Login and MFA** (M02.1 Identity and access): Sign in with your SyNECC account. On first login you enrol an authenticator app; it is required for every role.

## M

- **Managed data per company** (M24.2 Capacity and data volume): Open Administration > Capacity and data volume. Each row is one company; use Export for a CSV. You only see companies and modules you are granted.
- **Microsoft importer** (M04.3 Data integration and connectors): Upload the Microsoft IPAM export folder (zip) in Admin > Imports.
- **Module catalogue and panel** (M20.1 Documentation and help): docs/panel/index.html. Regenerate with python docs/catalog/build_catalog.py.

## N

- **Network attributes** (M05.8 IPAM): IPAM > Subnets: open a subnet and read Location and attributes. Levels missing on the network come from the closest container above it.
- **Network explorer** (M10.2 Topology and network explorer): Explore the network as a tree or a map; pick two addresses to see the likely path.
- **Network view** (Glossary): Infoblox space where the same addresses may exist again without conflict.
- **Network-to-endpoint correlation** (M05.7 IPAM): Open a subnet and choose the Endpoints tab to see every address with its DNS names and CMDB item side by side. Mismatches are flagged in the Findings column.
- **Not applicable to SyNECC** (M19.4 Administration and settings): Kept only as design reference.

## O

- **Options** (M06.3 DHCP): DHCP > DHCP options. Filter by level, option code or site; the site detail shows the options of its scopes.
- **OUI** (Glossary): First 24 bits of a MAC address, identifying the vendor.
- **Overlaps and conflicts** (M05.4 IPAM): Open DDI Operations > IPAM > Overlaps and conflicts (or Overview > Issues and conflicts for every check). Each finding names the object, the problem and the platforms involved. The Subnets list shows each subnet's health and utilisation.

## P

- **Palette** (Glossary): A named set of colour tokens for the SyNECC interface.
- **Palettes and appearance** (M01.2 Platform shell and experience): Open the palette dropdown in the top-right corner and pick a palette. It applies at once and is remembered on every device.
- **Ping, trace and path** (M18.1 Network tools): Gated.
- **Plan-to-change interface (prepares M22)** (M11.4 Network planning and architecture): A saved plan can be exported as a change set. In version 2 the same change set is sent for approval and applied to the platform.
- **Platform hardening** (M02.3 Identity and access): Platform admins set session and password policies here.
- **Platform resources and forecasts** (M17.3 Performance and service monitoring): Later.
- **Presentation mode** (M20.4 Documentation and help): Open the Presentation tab in the build panel. Use the arrow keys to move between slides.
- **Profile** (M02.2 Identity and access): Administration > My settings > My profile.
- **Propagation and DNSSEC** (M07.4 DNS): Needs live queries to authoritative servers (P5).
- **PRTG integration** (M17.4 Performance and service monitoring): Admin > Connectors > PRTG. Add the PRTG server URL and a read-only API token.
- **PTR** (Glossary): Reverse DNS record mapping an address to a name.

## Q

- **Query analytics** (M07.5 DNS): Needs query logs or resolver metrics; not available from exports.

## R

- **Reclamation** (M05.5 IPAM): Lists addresses with no sign of use for N days, as candidates to free.
- **Record explorer** (M07.2 DNS): DNS > Records. Filter by type; one name can hold several records.
- **Record lifecycle** (M07.3 DNS): DNS > Cleanup lists records that point nowhere, worst first.
- **Report library and exports** (M13.1 Reports and compliance): Overview > Reports. Choose the company in the top bar, then pick a report and a format (Excel, Word, CSV or HTML). On any table, the CSV and Excel buttons download the rows that match your filters; with rows selected, the bulk bar exports only those.
- **Reservation / fixed address** (Glossary): An address always given to one MAC.
- **Reservations** (M06.2 DHCP): DHCP > Fixed addresses and reservations. Search on the server by address, host name or MAC.
- **REST API** (M21.1 Public API and data feeds): Later.
- **Retention and backup** (M19.2 Administration and settings): Administration > Operations > System health and defaults (retention); scripts/backup.ps1 and scripts/restore-check.ps1 for backups.
- **Rogue and unknown devices** (M15.2 Security posture): Later.
- **Row-level security** (Glossary): Database rule that hides rows a user is not granted.

## S

- **Scheduled reports** (M13.2 Reports and compliance): Reports > Schedules.
- **Scope / range** (Glossary): The pool of addresses a DHCP server leases (Microsoft scope, Infoblox range).
- **Security posture** (M15.1 Security posture): Later.
- **Security tool integration research** (M15.4 Security posture): Lists the security tools SyNECC can exchange data with and the status of each evaluation.
- **Serval connector** (M23.1 ITSM and ticketing integration (Serval)): Admin > Connectors > Serval. Add the API token and map accounts to customers.
- **Service performance** (M17.1 Performance and service monitoring): Later.
- **Site and network builder** (M11.2 Network planning and architecture): Planning > New site. Pick a template and a size; SyNECC proposes subnets from free space and checks overlaps.
- **Snapshot** (Glossary): The state of one customer's data after one import run.
- **Snapshots and change detection** (M04.4 Data integration and connectors): Administration > Integration > Imports and changes. Open a run to see what changed and, for administrators, the rows that could not be read.
- **SNMPv3** (Glossary): Secure version of the protocol used to read device tables.
- **SOA** (Glossary): Start of Authority record: a zone's serial and timers.
- **Stale record** (Glossary): A DNS record whose address or device no longer exists.
- **Standard CRUD engine (data grid + drawer)** (M01.4 Platform shell and experience): Use the search box above any list, or Column filters and Advanced for precise filters. Tick rows to act on several at once. Double-click a row to open it; use Previous and Next in the drawer to review records one after another. Ctrl+S saves, Esc cancels.
- **Subnet calculator and VLSM planner** (M11.1 Network planning and architecture): Planning > Calculator. Start from a free block, click Divide until the sizes fit, and save the result as a plan.
- **Subnet tree and detail** (M05.2 IPAM): Expand the tree to a subnet. The heatmap shows each address: free, reserved, fixed, leased or conflict.
- **Supernet / container** (Glossary): A block that holds smaller subnets.
- **Support bundle** (Glossary): Compressed archive of logs and configuration a platform exports for troubleshooting.
- **Support bundle and archive analyzer** (M16.6 Audit): Audit > Bundles. Upload a support bundle; SyNECC extracts the logs, indexes them and keeps them for comparison.
- **Syslog** (Glossary): Standard protocol devices use to send log messages (RFC 5424).
- **Syslog ingestion at scale** (M16.4 Audit): Audit > Log sources. Point devices or relays at the SyNECC syslog collector; events appear per customer within seconds.
- **System health and defaults** (M19.3 Administration and settings): Administration > Operations > System health and defaults (health for platform administrators; defaults readable by everyone).

## T

- **Teams and people** (M03.2 Governance): Governance > Teams. Add people to a team; the team's grants apply to every member.
- **Threat intelligence and hardening** (M15.3 Security posture): Later.
- **Ticket context in SyNECC** (M23.2 ITSM and ticketing integration (Serval)): Object pages show related Serval tickets.
- **Ticket creation (v2)** (M23.3 ITSM and ticketing integration (Serval)): Version 2.

## U

- **Universal DDI** (Glossary): Infoblox's SaaS DDI managed from the Cloud Services Portal (CSP), read by API.
- **Unmanaged asset triage** (M09.4 Network asset inventory): Review devices that appear in discovery or leases but in no inventory.
- **User and admin guides** (M20.3 Documentation and help): docs/user-guide/ and docs/admin-guide/.
- **User settings and world clocks** (M02.5 Identity and access): Profile > Settings sets your default time zone. Click the clock in the top bar to add clocks for other zones or convert a time between zones.

## V

- **Vendors and lifecycle** (M09.3 Network asset inventory): Needs model data from discovery or CMDB.
- **Video tutorials** (M25.2 Assistant and guided learning): Learn SyNECC > Watch. Rebuild the videos after screen changes with pnpm run tutorials:record (Dev web app running).
- **VLSM** (Glossary): Variable-length subnet masks: subnets of different sizes inside one block.
- **VRF** (Glossary): Separate routing table on one router; addresses may repeat across VRFs.

## W

- **Workspace** (Glossary): SyNECC screen that keeps several modules side by side on one shared context.
- **World clock** (Glossary): Live clock for an extra time zone shown in the top bar.

## Z

- **Zones and zone health** (M07.1 DNS): DNS > Zones lists zones with a health score; open one to see which checks failed.
