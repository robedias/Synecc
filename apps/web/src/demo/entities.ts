/** Entity definitions for the demo screens. Governance is editable; platform data is read-only in v1. */
import type { EntityDef, Row } from "../engine/types";
import { CUSTOMERS, TEAMS } from "./data";

const STATUS = ["Active", "Onboarding", "Inactive"] as const;
const ROLES = ["Viewer", "Analyst", "Editor", "Customer admin"] as const;
const ZONES = ["Etc/GMT", "Europe/London", "America/Sao_Paulo", "America/New_York", "Asia/Singapore"] as const;
const SOURCES = ["Infoblox NIOS", "Infoblox Universal DDI", "Microsoft IPAM"] as const;
const today = () => new Date().toISOString().slice(0, 10);
const s = (v: unknown) => (v === undefined ? "" : String(v));
const names = (rows: readonly Row[], key = "name") => rows.map(r => s(r[key])).slice(0, 3).join(", ") + (rows.length > 3 ? ` and ${rows.length - 3} more` : "");

export const customerEntity: EntityDef = {
  id: "customers", singular: "customer", plural: "customers", statusField: "status",
  fields: [
    { key: "code", label: "Code", type: "text", required: true, mono: true, filter: "text", help: "Short unique code, for example CTSO." },
    { key: "name", label: "Name", type: "text", required: true, filter: "text" },
    { key: "status", label: "Status", type: "select", options: STATUS, required: true, filter: "select" },
    { key: "platforms", label: "Platforms", type: "text", filter: "text", help: "DDI platforms that feed this customer." },
    { key: "team", label: "Owning team", type: "select", options: TEAMS, filter: "select" },
    { key: "since", label: "Customer since", type: "date", filter: "date" }
  ],
  titleOf: r => s(r.name) || "New customer",
  impactOf: rows => `${names(rows)} and every access grant to ${rows.length > 1 ? "them" : "it"} will stop working. Imported platform data is kept for 30 days for audit, then purged.`,
  blank: () => ({ code: "", name: "", status: "Onboarding", platforms: "", team: undefined, since: today() })
};

export const teamEntity: EntityDef = {
  id: "teams", singular: "team", plural: "teams", statusField: "status",
  fields: [
    { key: "name", label: "Name", type: "text", required: true, filter: "text" },
    { key: "lead", label: "Team lead", type: "text", filter: "text" },
    { key: "members", label: "Members", type: "number", filter: "range" },
    { key: "status", label: "Status", type: "select", options: ["Active", "Inactive"], required: true, filter: "select" },
    { key: "description", label: "Description", type: "textarea", inGrid: false }
  ],
  titleOf: r => s(r.name) || "New team",
  impactOf: rows => `Members of ${names(rows)} lose every customer they reach only through ${rows.length > 1 ? "these teams" : "this team"}.`,
  blank: () => ({ name: "", lead: "", members: 0, status: "Active", description: "" })
};

export const personEntity: EntityDef = {
  id: "people", singular: "person", plural: "people", statusField: "status",
  fields: [
    { key: "name", label: "Name", type: "text", required: true, filter: "text" },
    { key: "email", label: "Email", type: "email", required: true, filter: "text", mono: true },
    { key: "kind", label: "Type", type: "select", options: ["Systal staff", "Customer staff"], required: true, filter: "select" },
    { key: "team", label: "Team", type: "select", options: TEAMS, filter: "select" },
    { key: "customer", label: "Home customer", type: "select", options: CUSTOMERS, filter: "select", help: "Customer staff only see their own customer." },
    { key: "timeZone", label: "Time zone", type: "select", options: ZONES, inGrid: false, help: "Default is GMT (Etc/GMT)." },
    { key: "status", label: "Status", type: "select", options: ["Active", "Disabled"], required: true, filter: "select" }
  ],
  titleOf: r => s(r.name) || "New person",
  impactOf: rows => `${names(rows)} will not be able to sign in. Sign-in identities stay in Keycloak until an administrator removes them.`,
  blank: () => ({ name: "", email: "", kind: "Systal staff", team: undefined, customer: undefined, timeZone: "Etc/GMT", status: "Active" })
};

export const grantEntity: EntityDef = {
  id: "grants", singular: "access grant", plural: "access grants",
  fields: [
    { key: "subject", label: "Team or person", type: "text", required: true, filter: "text" },
    { key: "subjectKind", label: "Subject type", type: "select", options: ["Team", "Person"], required: true, filter: "select" },
    { key: "customer", label: "Customer", type: "select", options: CUSTOMERS, required: true, filter: "select" },
    { key: "modules", label: "Modules", type: "text", required: true, filter: "text", help: "Comma-separated, for example DNS, DHCP, IPAM." },
    { key: "role", label: "Role", type: "select", options: ROLES, required: true, filter: "select" },
    { key: "validFrom", label: "Valid from", type: "date", required: true, filter: "date" },
    { key: "validTo", label: "Valid to", type: "date", filter: "date", help: "Leave empty for no end date." }
  ],
  titleOf: r => r.subject ? `${s(r.subject)} on ${s(r.customer)}` : "New access grant",
  impactOf: rows => `${rows.length} grant${rows.length > 1 ? "s" : ""} will be revoked at once. Affected people lose access on their next request.`,
  blank: () => ({ subject: "", subjectKind: "Team", customer: undefined, modules: "", role: "Viewer", validFrom: today(), validTo: "" })
};

export const subnetEntity: EntityDef = {
  id: "subnets", singular: "subnet", plural: "subnets", readOnly: true, customerScoped: true,
  fields: [
    { key: "network", label: "Network", type: "cidr", mono: true, filter: "text" },
    { key: "name", label: "Name", type: "text", filter: "text" },
    { key: "site", label: "Site", type: "text", filter: "text" },
    { key: "vlan", label: "VLAN", type: "number", filter: "range" },
    { key: "utilisation", label: "Utilisation", type: "number", unit: "%", filter: "range" },
    { key: "status", label: "Status", type: "select", options: ["In use", "Conflict"], filter: "select" },
    { key: "source", label: "Source", type: "select", options: SOURCES, filter: "select" },
    { key: "lastSync", label: "Last sync", type: "date", filter: "date" }
  ],
  titleOf: r => `${s(r.network)} ${s(r.name)}`,
  blank: () => ({})
};

export const zoneEntity: EntityDef = {
  id: "zones", singular: "DNS zone", plural: "DNS zones", readOnly: true, customerScoped: true,
  fields: [
    { key: "zone", label: "Zone", type: "text", mono: true, filter: "text" },
    { key: "type", label: "Type", type: "select", options: ["Authoritative", "Forward", "Stub", "Reverse"], filter: "select" },
    { key: "view", label: "View", type: "text", filter: "text" },
    { key: "records", label: "Records", type: "number", filter: "range" },
    { key: "dnssec", label: "DNSSEC", type: "select", options: ["Signed", "Unsigned"], filter: "select" },
    { key: "source", label: "Source", type: "select", options: SOURCES, filter: "select" },
    { key: "lastSync", label: "Last sync", type: "date", filter: "date" }
  ],
  titleOf: r => s(r.zone),
  blank: () => ({})
};
