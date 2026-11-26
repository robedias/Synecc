<!-- GENERATED:START (from synecc-catalog.json; do not edit inside) -->
# M09 Network asset inventory

Every device and interface per customer, from DDI data first and discovery later, with location, vendor and lifecycle.

*Phase P2 · Priority MVP*

## What you can do

- **Device list and detail** (Built): Devices > List. Each device shows the addresses, DNS names and reservations linked to it.
- **Locations and sites** (Built): IPAM > Sites and locations. Open a region, country, state or city in the tree to compare its sites, or open a site to see its networks, VLANs, DHCP ranges and options, fixed addresses, leases, devices, interfaces and findings. Location comes from the platforms' attributes; administrators map attribute names under Administration > Integration > Location attributes.
- **Vendors and lifecycle** (Designed): Needs model data from discovery or CMDB.
- **Unmanaged asset triage** (Not started): Review devices that appear in discovery or leases but in no inventory.

## Where the data comes from

- **Network discovery**: Discovery enriches devices with interfaces and neighbours.
- **ServiceNow CMDB**: CMDB parity (P5).

## Before you start

- DDI data loaded (M05-M07)
- Hierarchy source (extensible attributes, open question)

## Terms

Asset vs configuration item, MAC/IP/hostname correlation, Site and location hierarchy, Hardware lifecycle (EoS/EoL), Unmanaged asset triage.
<!-- GENERATED:END -->

## How-to

### Browse sites and locations (M09.2)

1. Choose the company in the top bar and open **DDI Operations > IPAM > Sites and locations** (or press Ctrl+K and type `sites`).
2. The tree on the left is **Region > Country > State > City > Site**. The number next to each level counts its sites; a coloured number next to a site counts its findings (red: critical).
3. Click a region, country, state or city to see a table of its sites with networks, IPv4 use, VLANs, DHCP ranges, active leases, devices and findings. Click a row to open that site.
4. A site opens with its location, address and buildings, key figures and one tab per kind of object: **Networks**, **VLANs**, **DHCP ranges**, **DHCP options**, **Fixed and reserved**, **Leases**, **Devices**, **Interfaces** and **Findings**. Every tab has a filter box and an **Excel** button.
5. **No site** at the bottom of the tree collects networks and devices that carry no site attribute anywhere. Fix them on the platform (add the site attribute to the network or to its container).

### Where the location comes from

- SyNECC reads the attributes every platform already has: Infoblox NIOS **extensible attributes**, Infoblox Universal DDI **tags**, Microsoft IPAM **custom fields** (CustomConfiguration), and the site of discovered devices.
- Default names are recognised for every company, for example `Region`, `Country`, `State`, `City`, `Site`, `SiteName`, `Building_ID`, `Building`, `Site_Address`. Administrators add or change names under **Administration > Integration > Location attributes**, for all companies or for one company. Changes apply at that company's next import.
- A network without some levels takes them from the closest container above it. A device takes its own site, else the site of the subnet of its management address.
- Names are matched loosely: `Site 001`, `SITE-001` and `site_001` are the same site. When platforms disagree (for example two countries for one site) SyNECC shows the most common value and raises **Site attributes disagree**.

### Checks

- **Site attributes disagree** (warning): objects of one site carry different region, country, state or city values.
- **Network without a site** (info): no site attribute on the network or any container above it.
- **Device in another site's subnet** (warning): the device declares a site different from the site of its management subnet.

### Report

**Overview > Reports > Sites and locations** downloads the sites with their counts, networks by site, VLANs by site and devices by site, in Excel, Word, CSV or HTML. Only the modules you are granted appear.
