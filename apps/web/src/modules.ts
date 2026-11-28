/**
 * Module contexts shown in the app switcher (top-left grid). Each context swaps the sidebar menu.
 * Item ids are screen ids; `catalog` links the screen to its submodule in docs/catalog/synecc-catalog.json.
 */
import type { ModuleContext } from "./engine/nav";

export const CONTEXTS: readonly ModuleContext[] = [
  {
    id: "ddi", label: "DDI Operations", icon: "network", description: "DNS, DHCP and IPAM across every platform",
    groups: [
      { id: "overview", label: "Overview", icon: "gauge", items: [
        { id: "dashboard", label: "Executive dashboard", catalog: "M12.1", keywords: ["kpi", "summary"] },
        { id: "insights", label: "Company comparison", catalog: "M12.2", keywords: ["compare", "companies", "customers", "cross-company", "insights"] },
        { id: "reports", label: "Reports", catalog: "M13.1", keywords: ["export", "excel", "word", "csv", "html", "xlsx", "docx"] },
        { id: "data-sources", label: "Data sources", catalog: "M19.1", keywords: ["connector", "connectors", "data connector", "import", "infoblox", "microsoft", "uddi", "cmdb", "freshness", "integration"] },
        { id: "issues", label: "Issues and conflicts", catalog: "M05.4", keywords: ["findings", "problems", "hygiene", "conflict", "dhcp", "dns", "ptr"] }
      ] },
      { id: "ipam", label: "IPAM", icon: "network", items: [
        { id: "sites", label: "Sites and locations", catalog: "M09.2", keywords: ["location", "branch", "region", "country", "state", "city", "building", "address", "tree", "extensible attributes", "tags"] },
        { id: "subnets", label: "Subnets", catalog: "M05.2", keywords: ["networks", "cidr", "prefix", "vlan", "attributes"] },
        { id: "addresses", label: "IP addresses", catalog: "M05.3", keywords: ["ip", "host", "mac"] },
        { id: "vlans", label: "VLANs", catalog: "M05.6", keywords: ["vlan", "dual stack", "ports", "interfaces"] },
        { id: "ipv6", label: "IPv6 prefixes", catalog: "M05.6", keywords: ["ipv6", "prefix", "dual stack", "aaaa"] },
        { id: "overlaps", label: "Overlaps and conflicts", catalog: "M05.4", keywords: ["overlap", "duplicate", "conflict", "mac", "full", "unused"] }
      ] },
      { id: "dns", label: "DNS", icon: "globe", items: [
        { id: "zones", label: "Zones", catalog: "M07.1", keywords: ["domain", "dnssec"] },
        { id: "records", label: "Records", catalog: "M07.2", keywords: ["a", "aaaa", "cname", "ptr"] },
        { id: "dns-trace", label: "DNS path tracer", catalog: "M18.4", keywords: ["dig", "trace", "resolution"] }
      ] },
      { id: "dhcp", label: "DHCP", icon: "router", items: [
        { id: "scopes", label: "Scopes and ranges", catalog: "M06.1", keywords: ["pool", "range", "exclusion", "reserved"] },
        { id: "reservations", label: "Fixed addresses and reservations", catalog: "M06.2", keywords: ["fixed", "reservation", "reserved", "mac"] },
        { id: "dhcp-options", label: "DHCP options", catalog: "M06.3", keywords: ["option", "router", "dns", "class", "vendor", "code"] },
        { id: "leases", label: "Leases", catalog: "M06.5", keywords: ["lease", "mac", "client"] },
        { id: "dhcp-servers", label: "Servers and failover", catalog: "M06.4", keywords: ["server", "failover", "partner", "dhcp", "dns"] }
      ] }
    ]
  },
  {
    id: "assets", label: "Network Assets", icon: "server", description: "Devices, discovery and lifecycle",
    groups: [
      { id: "inventory", label: "Inventory", icon: "server", items: [
        { id: "devices", label: "Devices", catalog: "M09.1", keywords: ["switch", "router", "firewall"] },
        { id: "cmdb", label: "CMDB items", catalog: "M04.6", keywords: ["cmdb", "servicenow", "configuration item", "ci", "server", "endpoint"] },
        { id: "discovery", label: "Discovery runs", catalog: "M08.1", keywords: ["snmp", "lldp", "cdp"] }
      ] },
      { id: "lifecycle", label: "Lifecycle", icon: "calendar", items: [
        { id: "licences", label: "Licences and software", catalog: "M19.5", keywords: ["expiry", "os", "vulnerability"] }
      ] }
    ]
  },
  {
    id: "planning", label: "Planning", icon: "ruler", description: "Addressing, sites and capacity decisions",
    groups: [
      { id: "addressing", label: "Addressing", icon: "calculator", items: [
        { id: "planner", label: "Subnet planner", catalog: "M11.1", keywords: ["vlsm", "calculator", "ipv6", "divide", "join"] },
        { id: "forecast", label: "Capacity forecast", catalog: "M11.3", keywords: ["forecast", "trend", "growth", "full", "exhaustion", "capacity"] }
      ] }
    ]
  },
  {
    id: "security", label: "Security and Logs", icon: "shield", description: "Findings, syslog and alerts",
    groups: [
      { id: "logs", label: "Logs", icon: "scroll", items: [
        { id: "syslog", label: "Syslog explorer", catalog: "M16.4", keywords: ["regex", "pattern"] },
        { id: "bundles", label: "Support bundles", catalog: "M16.6", keywords: ["gz", "archive"] }
      ] },
      { id: "alerts", label: "Alerts", icon: "bell", items: [
        { id: "alerts", label: "Alert inbox", catalog: "M14.2", keywords: ["alarm", "incident", "acknowledge", "resolve"] },
        { id: "alert-rules", label: "Alert rules", catalog: "M14.1", keywords: ["threshold", "rule", "notification"] }
      ] }
    ]
  },
  {
    id: "governance", label: "Governance", icon: "users", description: "Customers, teams, people and access",
    groups: [
      { id: "directory", label: "Directory", icon: "building", items: [
        { id: "customers", label: "Customers", catalog: "M03.1", keywords: ["tenant", "company"] },
        { id: "teams", label: "Teams", catalog: "M03.2", keywords: ["group"] },
        { id: "people", label: "People", catalog: "M03.2", keywords: ["user", "staff"] }
      ] },
      { id: "access", label: "Access", icon: "key", items: [
        { id: "grants", label: "Access grants", catalog: "M03.3", keywords: ["permission", "rights", "role"] },
        { id: "access-review", label: "Access review", catalog: "M03.4", keywords: ["review", "recertification", "expired", "inactive", "grants"] },
        { id: "audit", label: "Audit log", catalog: "M16.2", keywords: ["history", "who"] }
      ] }
    ]
  },
  {
    id: "admin", label: "Administration", icon: "settings", description: "Connectors, settings and help",
    groups: [
      { id: "integration", label: "Integration", icon: "plug", items: [
        { id: "connectors", label: "Connectors", catalog: "M04.1", keywords: ["infoblox", "microsoft", "api", "uddi"] },
        { id: "imports", label: "Imports and changes", catalog: "M04.4", keywords: ["import", "run", "history", "change", "incremental", "errors", "partial"] },
        { id: "location-attributes", label: "Location attributes", catalog: "M09.2", keywords: ["extensible attributes", "tags", "custom fields", "site", "region", "mapping"] }
      ] },
      { id: "operations", label: "Operations", icon: "gauge", items: [
        { id: "system-health", label: "System health and defaults", catalog: "M19.3", keywords: ["health", "worker", "status", "retention", "backup", "defaults", "settings"] },
        { id: "capacity", label: "Capacity and data volume", catalog: "M24.2", keywords: ["count", "records", "tables", "size", "report", "company", "volume"] }
      ] },
      { id: "help", label: "Help", icon: "book", items: [
        { id: "learn", label: "Learn SyNECC", catalog: "M25.1", keywords: ["tour", "tutorial", "video", "walk-through", "learn", "training", "assistant"] },
        { id: "help", label: "Help centre", catalog: "M20.2", keywords: ["guide", "manual", "how", "documentation", "f1"] }
      ] },
      { id: "me", label: "My settings", icon: "user", items: [
        { id: "profile", label: "My profile", catalog: "M02.2", keywords: ["profile", "preferences", "start", "default company", "palette"] },
        { id: "settings", label: "Time zones and clocks", catalog: "M02.5", keywords: ["gmt", "clock", "timezone"] }
      ] }
    ]
  }
];
