/**
 * Synthetic demo data (Dev only, AGENTS.md section 3: "Dev (local, synthetic seeds)").
 * No customer export is used here. Replaced by the governance and inventory APIs in Phase P1.
 */
import type { Row } from "../engine/types";

export const CUSTOMERS = ["Contoso Group", "Fabrikam Media", "Northwind Retail"] as const;

let seq = 0;
/** Opaque ids: random-looking, never sequential in the UI. */
const id = (prefix: string): string => `${prefix}_${(++seq * 2654435761 % 4294967296).toString(36)}${seq.toString(36)}`;

export function newId(prefix: string): string {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  return `${prefix}_${Array.from(bytes, b => b.toString(16).padStart(2, "0")).join("")}`;
}

export const customers: Row[] = [
  { id: id("cus"), code: "CTSO", name: "Contoso Group", status: "Active", platforms: "Infoblox NIOS, Microsoft IPAM", team: "DDI Operations", since: "2023-04-01" },
  { id: id("cus"), code: "FBKM", name: "Fabrikam Media", status: "Active", platforms: "Infoblox Universal DDI", team: "Network Architecture", since: "2024-09-15" },
  { id: id("cus"), code: "NWND", name: "Northwind Retail", status: "Onboarding", platforms: "Microsoft DNS/DHCP", team: "Service Desk L2", since: "2026-10-01" }
];

export const TEAMS = ["DDI Operations", "Network Architecture", "Service Desk L2", "Security Operations"] as const;

export const teams: Row[] = [
  { id: id("tea"), name: "DDI Operations", lead: "Ana Ribeiro", members: 6, status: "Active", description: "Runs DNS, DHCP and IPAM for managed customers" },
  { id: id("tea"), name: "Network Architecture", lead: "James Okafor", members: 4, status: "Active", description: "Designs sites, addressing plans and segmentation" },
  { id: id("tea"), name: "Service Desk L2", lead: "Priya Nair", members: 11, status: "Active", description: "Second-line support and change follow-up" },
  { id: id("tea"), name: "Security Operations", lead: "Tom Weiss", members: 5, status: "Inactive", description: "Log and threat monitoring" }
];

const FIRST = ["Ana", "James", "Priya", "Tom", "Lucia", "Marek", "Sofia", "Daniel", "Hana", "Omar", "Elena", "Kofi", "Mei", "Rafael", "Ingrid", "Arjun"];
const LAST = ["Ribeiro", "Okafor", "Nair", "Weiss", "Moreno", "Novak", "Rossi", "Smith", "Sato", "Haddad", "Petrova", "Mensah", "Chen", "Costa", "Berg", "Iyer"];
const ZONES = ["Etc/GMT", "Europe/London", "America/Sao_Paulo", "America/New_York", "Asia/Singapore"];

export const people: Row[] = FIRST.map((f, i) => {
  const last = LAST[i] ?? "User";
  const staff = i < 11;
  return {
    id: id("per"),
    name: `${f} ${last}`,
    email: `${f}.${last}`.toLowerCase() + (staff ? "@systal.example" : "@customer.example"),
    kind: staff ? "Systal staff" : "Customer staff",
    team: staff ? TEAMS[i % TEAMS.length] : undefined,
    customer: staff ? undefined : CUSTOMERS[i % CUSTOMERS.length],
    timeZone: ZONES[i % ZONES.length],
    status: i === 7 ? "Disabled" : "Active"
  };
});

export const grants: Row[] = [
  { id: id("gra"), subject: "DDI Operations", subjectKind: "Team", customer: "Contoso Group", modules: "DNS, DHCP, IPAM", role: "Analyst", validFrom: "2026-01-01", validTo: "" },
  { id: id("gra"), subject: "DDI Operations", subjectKind: "Team", customer: "Fabrikam Media", modules: "DNS, DHCP, IPAM", role: "Analyst", validFrom: "2026-01-01", validTo: "" },
  { id: id("gra"), subject: "Network Architecture", subjectKind: "Team", customer: "Contoso Group", modules: "IPAM, Planning, Devices", role: "Editor", validFrom: "2026-03-01", validTo: "" },
  { id: id("gra"), subject: "Service Desk L2", subjectKind: "Team", customer: "Northwind Retail", modules: "DNS, DHCP", role: "Viewer", validFrom: "2026-10-01", validTo: "2027-03-31" },
  { id: id("gra"), subject: "Mei Chen", subjectKind: "Person", customer: "Fabrikam Media", modules: "IPAM", role: "Viewer", validFrom: "2026-06-01", validTo: "2026-12-31" },
  { id: id("gra"), subject: "Security Operations", subjectKind: "Team", customer: "Contoso Group", modules: "Security, Logs", role: "Analyst", validFrom: "2025-01-01", validTo: "2026-06-30" }
];

const SITES: Record<string, string[]> = {
  "Contoso Group": ["London HQ", "Manchester", "Dublin DC"],
  "Fabrikam Media": ["Sao Paulo", "Rio de Janeiro", "Lisbon"],
  "Northwind Retail": ["New York", "Chicago", "Singapore"]
};
const SUBNET_NAMES = ["Users", "Wi-Fi", "Voice", "Servers", "Management", "Printers", "Guest", "IoT", "DMZ", "Storage"];
const SOURCES = ["Infoblox NIOS", "Infoblox Universal DDI", "Microsoft IPAM"];

/** Deterministic pseudo-random numbers so the demo looks the same on every load. */
function rng(seed: number): () => number {
  let s = seed;
  return () => { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648; };
}

export const subnets: Row[] = CUSTOMERS.flatMap((customer, ci) => {
  const r = rng(ci + 7);
  const sites = SITES[customer] ?? [];
  return sites.flatMap((site, si) => SUBNET_NAMES.map((name, ni) => {
    const length = name === "Users" || name === "Wi-Fi" ? 23 : name === "Management" ? 27 : 24;
    const third = ni * 2;
    return {
      id: id("sub"),
      customer,
      network: `10.${10 + ci * 10 + si}.${third}.0/${length}`,
      name: `${name} ${site}`,
      site,
      vlan: 100 + ni * 10 + si,
      utilisation: Math.round(r() * 100),
      source: SOURCES[(ci + si) % SOURCES.length],
      status: r() > 0.9 ? "Conflict" : "In use",
      lastSync: `2026-11-${String(10 + Math.floor(r() * 14)).padStart(2, "0")}`
    };
  }));
});

const ZONE_TYPES = ["Authoritative", "Forward", "Stub", "Reverse"];
export const zones: Row[] = CUSTOMERS.flatMap((customer, ci) => {
  const base = ["contoso.example", "fabrikam.example", "northwind.example"][ci] ?? "example.net";
  const r = rng(ci + 31);
  return ["", "corp.", "dev.", "mail.", "eu.", "10.in-addr.arpa"].map((p, i) => ({
    id: id("zon"),
    customer,
    zone: p.endsWith(".arpa") ? p : `${p}${base}`,
    type: p.endsWith(".arpa") ? "Reverse" : ZONE_TYPES[i % 3],
    view: i % 2 ? "internal" : "default",
    records: Math.round(r() * 4000) + 12,
    source: SOURCES[(ci + i) % 2],
    dnssec: i === 0 ? "Signed" : "Unsigned",
    lastSync: `2026-11-${String(12 + i).padStart(2, "0")}`
  }));
});
