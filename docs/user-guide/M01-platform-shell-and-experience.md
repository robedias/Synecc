<!-- GENERATED:START (from synecc-catalog.json; do not edit inside) -->
# M01 Platform shell and experience

The persistent frame every screen lives in: app switcher, top bar with breadcrumbs, global command palette, profile and notifications, a collapsible sidebar, and one standard CRUD engine (data grid + drawer) for every record type.

*Phase P2 · Priority MVP*

## What you can do

- **App shell and navigation** (Built): Open the grid icon at the top left to switch module. Pin a screen with the star next to it in the sidebar. Collapse the sidebar with the button at its bottom; hover an icon to see its submenu.
- **Palettes and appearance** (Built): Open the palette dropdown in the top-right corner and pick a palette. It applies at once and is remembered on every device.
- **Global search** (Built): Press Ctrl+K anywhere and type an address (10.1.2.3), a prefix (10.1.0.0/16), a MAC (aa:bb:cc:dd:ee:ff), or part of a name; pick a result to open it.
- **Standard CRUD engine (data grid + drawer)** (Built): Use the search box above any list, or Column filters and Advanced for precise filters. Tick rows to act on several at once. Double-click a row to open it; use Previous and Next in the drawer to review records one after another. Ctrl+S saves, Esc cancels.

## Where the data comes from

- **Documentation and help**: Help button opens the indexed help at the current screen's topic.
- **Alerts and notifications**: Alert bell shows open alerts for the selected customer.

## Before you start

- Palette decision (done)
- Identity (M02) for the user menu
- Governance (M03) for the customer switcher

## Terms

Information architecture, Persistent app shell, Collapsible hierarchical navigation, Command palette, Standard CRUD lifecycle, Data grid (filter, sort, page, bulk actions), Design tokens, Accessibility (WCAG 2.1 AA), Responsive layout, Global search indexing.
<!-- GENERATED:END -->

## How-to

### Find your way around

- **Switch module:** click the grid icon at the top left (next to the SyNECC logo) and pick a module: DDI Operations, Network Assets, Planning, Security and Logs, Governance or Administration. The sidebar changes to that module's menu; nothing reloads.
- **Know where you are:** the breadcrumb in the top bar always shows Module > Group > Screen, and the open record when a drawer is open. Each part is a link (see Breadcrumbs and Back below).
- **Jump anywhere:** press **Ctrl+K** (or click "Search or jump to…"). Type a few words, such as `subnets`, `add team` or a customer name, then use the arrow keys and **Enter**.
- **Change customer:** use the customer list in the top bar. DNS, DHCP and IPAM screens then show only that customer.
- **Light or dark:** the sun/moon button switches between light and dark. Pick any of the five palettes in the profile menu (person icon, top right).

### Sidebar

- Click a group (for example **Directory**) to open or close it; its screens appear indented below it.
- Hover a screen and click the **star** to pin it to **Favorites** (up to 5). Your last 5 screens appear under **Recent**.
- Click **Collapse** at the bottom of the sidebar to keep only icons. Hover an icon to see its screens in a floating menu.

### Lists (data grid)

- Type in **Search** to filter instantly across all columns. **Column filters** adds a filter box under each header; **Advanced** opens a panel for exact values, number ranges and date ranges. Active advanced filters show as chips you can remove one by one.
- Click a column header to sort ascending, again for descending, a third time to clear.
- Choose 10, 25, 50 or 100 rows per page at the bottom, and compact or comfortable rows with the two density buttons.
- Tick rows to open the bulk bar at the bottom: **Export CSV**, **Change status** and **Delete selected** (when your role allows it).
- **Export** in the toolbar downloads every row that matches the current filters.

### Records (drawer)

- **Add:** the primary button at the top right of the list, or **Alt+N**.
- **Open:** the pencil (edit) or the eye (view only) at the end of a row, or double-click the row.
- **Review in sequence:** use **Previous** and **Next** in the drawer header to move through the filtered list without going back to it.
- **Save** with the button or **Ctrl+S**. **Save and new** saves and opens an empty form for the next record. **Cancel** or **Esc** closes; if you changed something, SyNECC asks before discarding it.
- **Delete** sits on the left of the action bar, away from Save. Deleting always opens a confirmation that explains the impact and needs you to tick "I understand".
- Data imported from DNS, DHCP and IPAM platforms opens read-only: SyNECC v1 never writes back to customer platforms.

### Breadcrumbs and Back

- Every part of the breadcrumb in the top bar is a link. Click the **module** (first part) to open a map of every module, group and screen of SyNECC and jump to any of them. Click the **group** to list its screens and the other groups of the module. When a record is open, click the **screen** to close the record and return to its list.
- The **Back** arrow before the breadcrumb (or **Alt+Left**) returns to the previous screen.

### Animated background

- The sign-in screen shows the animated background from `apps/web/public/media/background.gif` behind the sign-in card.
- In the profile menu (person icon, top right) choose **Animated background: Off, Subtle or Medium** to show it behind the interface too; the choice is kept in this browser.
- When the file is missing, or when the computer asks for reduced motion (Windows: Settings > Accessibility > Visual effects > Animation effects off), the normal background is shown.

### Search the data (M01.3)

Press **Ctrl+K** and type what you are looking for. Besides screens and actions, SyNECC searches the data of every company you can see:

- an IP address (`10.1.2.3`, `2001:db8::1`): its subnet, IPAM records, DNS records, device, DHCP lease and CMDB item;
- a prefix (`10.1.0.0/16`): the same subnet, the ones it is inside and the ones inside it;
- a MAC address (`aa:bb:cc:dd:ee:ff`, `aa-bb-…`, `aabb.ccdd.eeff`): addresses, leases, device interfaces, CMDB items;
- any other text: sites, subnet names, devices, zones, DNS names, IPAM host names, CMDB items.

Pick a result: SyNECC switches to its company, opens its screen and opens the record.
