/**
 * Tour scripts (catalogue M25): one script per task, the single source for the live walk-through (Driver.js on the
 * real screen) and for the recorded video tutorial (scripts/tutorials/record.mjs plays the same script).
 * Steps point at stable `data-tour` attributes, never at CSS classes; a test checks every target exists.
 */

/** Actions a step may run before it is shown (the recorder runs them too). */
export type TourAction = "openFirstRow" | "closeRecord" | "openPalette" | "closePalette" | "openModuleMenu" | "closeMenus" | "selectFirstRow" | "clearSelection" | "openFirstSite";

export interface TourStep {
  /** data-tour target; omitted = a centred message. */
  target?: string;
  title: string;
  text: string;
  before?: TourAction;
}

export interface Tour {
  id: string;
  title: string;
  /** One line shown in Help and by the assistant. */
  summary: string;
  /** Screen the tour starts on ("*" = any screen). */
  screen: string;
  /** Screens where the assistant may suggest it. */
  screens: readonly string[];
  /** Runs without sign-in in demo mode, so the recorder can make its video now. */
  demo: boolean;
  steps: readonly TourStep[];
}

export const TOURS: readonly Tour[] = [
  {
    id: "navigation", title: "Find your way around", summary: "Modules, breadcrumbs, Back, company and help in two minutes.", screen: "*", screens: ["*"], demo: true,
    steps: [
      { title: "Welcome to SyNECC", text: "This tour shows how to move around. Use Next, or the arrow keys; Esc stops it at any time." },
      { target: "module-switcher", title: "Modules", text: "Click the grid to switch between DDI Operations, Network Assets, Planning, Security, Governance and Administration." },
      { target: "breadcrumbs", title: "Breadcrumbs are links", text: "Click the module for a map of every screen, the group for its screens, or the screen to close an open record." },
      { target: "sidebar", title: "Menu", text: "The screens of the current module. Hover one and click the star to pin it to Favorites." },
      { target: "company", title: "Company", text: "Everything you see belongs to the company chosen here. Your grants decide which companies are listed." },
      { target: "search", title: "Search everything", text: "Ctrl+K: jump to a screen, or find an IP, prefix, MAC or name in every company you can see." },
      { target: "help", title: "Help on every screen", text: "F1 or this button opens the help for the current screen, with its tours and videos." }
    ]
  },
  {
    id: "find-in-list", title: "Find what you need in a list", summary: "Search, column filters, advanced filters, sorting and pages.", screen: "subnets", screens: ["subnets", "addresses", "devices", "records", "issues", "leases", "cmdb", "vlans"], demo: true,
    steps: [
      { target: "grid-search", title: "Search", text: "Type to filter every column at once, instantly." },
      { target: "column-filters", title: "Column filters", text: "Adds a filter box under each column header." },
      { target: "advanced-filters", title: "Advanced filters", text: "Exact values, number and date ranges. Active filters show as chips you can remove one by one." },
      { target: "grid", title: "Sort", text: "Click a column header to sort; click again to reverse." },
      { target: "pager", title: "Pages", text: "Choose 10 to 100 rows per page and move between pages." }
    ]
  },
  {
    id: "open-record", title: "Open a record and move through the list", summary: "Open, read, Previous and Next, close.", screen: "subnets", screens: ["subnets", "devices", "issues", "cmdb", "leases", "records", "teams", "people", "grants", "customers"], demo: true,
    steps: [
      { target: "row-actions", title: "Open a record", text: "Click the pencil (or the eye when you can only view), or double-click the row." },
      { target: "record", title: "The record", text: "Every field of the record. Data imported from the platforms is read-only.", before: "openFirstRow" },
      { target: "record-nav", title: "Previous and Next", text: "Move through the filtered list without going back to it." },
      { target: "record-actions", title: "Close", text: "Esc or Close. If you changed something, SyNECC asks before discarding it." },
      { target: "breadcrumbs", title: "Back to the list", text: "Clicking the screen name in the breadcrumb also closes the record.", before: "closeRecord" }
    ]
  },
  {
    id: "export", title: "Export a list to Excel or CSV", summary: "The filtered rows, or only the rows you tick.", screen: "subnets", screens: ["subnets", "addresses", "devices", "records", "issues", "leases", "cmdb", "vlans", "ipv6"], demo: true,
    steps: [
      { target: "grid-search", title: "Filter first", text: "Exports contain the rows that match your search and filters." },
      { target: "export-csv", title: "CSV", text: "Downloads the filtered rows as a CSV file for other tools." },
      { target: "export-excel", title: "Excel", text: "Downloads an Excel workbook (when signed in)." },
      { target: "bulk-bar", title: "Only some rows", text: "Tick rows to export only those from the bar at the bottom.", before: "selectFirstRow" },
      { title: "That's it", text: "Formulas in the data are always written as plain text, so a spreadsheet cannot run them.", before: "clearSelection" }
    ]
  },
  {
    id: "search-data", title: "Search an address, MAC or name", summary: "Ctrl+K finds data in every company you can see.", screen: "*", screens: ["*"], demo: true,
    steps: [
      { target: "search", title: "Open the search", text: "Click here or press Ctrl+K anywhere." },
      { target: "palette-input", title: "Type", text: "A screen name, an action (add team), or when signed in an IP, a prefix like 10.1.0.0/16, a MAC address or part of a name.", before: "openPalette" },
      { title: "Pick a result", text: "SyNECC switches to the result's company, opens its screen and the record.", before: "closePalette" }
    ]
  },
  {
    id: "grant-access", title: "Give a team or person access", summary: "Customer, modules, role and dates.", screen: "grants", screens: ["grants", "teams", "people"], demo: true,
    steps: [
      { target: "add", title: "Grant access", text: "Platform administrators add a grant here (Alt+N). In Teams and People, the Access section does the same for that team or person." },
      { target: "grid", title: "Every grant", text: "Who sees which customer and modules, with what role and until when." },
      { target: "row-actions", title: "Change or revoke", text: "The pencil changes a grant; the bin revokes it after a confirmation." }
    ]
  },
  {
    id: "sites", title: "Explore sites and locations", summary: "The location tree and everything tied to a site.", screen: "sites", screens: ["sites", "subnets", "devices"], demo: false,
    steps: [
      { target: "site-tree", title: "The location tree", text: "Region, country, state, city and site, built from the platforms' attributes. Click a level to compare its sites." },
      { target: "site-head", title: "A site", text: "Its location, address and buildings, with the key figures.", before: "openFirstSite" },
      { target: "site-tabs", title: "Everything at this site", text: "Networks, VLANs, DHCP ranges and options, fixed addresses, leases, devices, interfaces and findings, each with Excel." }
    ]
  },
  {
    id: "work-findings", title: "Work on a finding", summary: "Acknowledge it or accept the risk until a date.", screen: "issues", screens: ["issues", "overlaps"], demo: false,
    steps: [
      { target: "grid", title: "Findings", text: "Every problem SyNECC's checks found, with severity, status and first-seen date." },
      { target: "finding-actions", title: "Act on it", text: "Operators acknowledge, reopen or accept the risk with a reason and an expiry (at most a year).", before: "openFirstRow" },
      { target: "breadcrumbs", title: "Done", text: "An accepted risk survives imports and stops raising alerts until it expires.", before: "closeRecord" }
    ]
  },
  {
    id: "data-sources", title: "Check where the data comes from", summary: "Connectors, freshness and the latest imports.", screen: "data-sources", screens: ["data-sources", "connectors", "imports"], demo: false,
    steps: [
      { target: "sources-kpis", title: "At a glance", text: "Connectors, failures and sources older than 48 hours." },
      { target: "sources-actions", title: "Manage", text: "Open the connectors (administrators add and change them) or the full import history." },
      { target: "sources-freshness", title: "Freshness", text: "The last import of every source, its result and how many objects it changed." }
    ]
  },
  {
    id: "reports", title: "Download a report", summary: "Excel, Word, CSV or HTML, limited to your grants.", screen: "reports", screens: ["reports", "dashboard"], demo: false,
    steps: [
      { target: "report-list", title: "Reports", text: "Pick a report and a format. Excel has a summary sheet and one sheet per table; HTML prints to PDF." },
      { target: "company", title: "For which company", text: "Most reports are for the company chosen here; Managed data per company covers all you can see." }
    ]
  }
];

export const tourById = (id: string) => TOURS.find(t => t.id === id);
/** Tours offered on a screen, most specific first. */
export const toursFor = (screen: string) => [...TOURS.filter(t => t.screens.includes(screen)), ...TOURS.filter(t => t.screens.includes("*") && !t.screens.includes(screen))];
