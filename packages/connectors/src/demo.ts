/**
 * Large synthetic demo dataset (Dev and demos only; AGENTS.md: Dev uses synthetic data).
 * Fictional companies, each fed by two platforms (Infoblox NIOS for most sites, Microsoft IPAM for sites being
 * migrated), with every network issue SyNECC detects or will detect injected on purpose and COUNTED, so tests and
 * people can check that each issue is found. Fully deterministic for a given seed and scale.
 */
import { emptySnapshot, type ImportIssue, type ImportResult, type Snapshot } from "./model.js";

export interface DemoCompany { code: string; name: string; domain: string; sites: number; platforms: string }

export const DEMO_COMPANIES: readonly DemoCompany[] = [
  { code: "CTSO", name: "Contoso Group", domain: "contoso.example", sites: 150, platforms: "Infoblox NIOS, Microsoft IPAM" },
  { code: "FBKM", name: "Fabrikam Media", domain: "fabrikam.example", sites: 110, platforms: "Infoblox NIOS, Microsoft IPAM" },
  { code: "NWND", name: "Northwind Retail", domain: "northwind.example", sites: 90, platforms: "Infoblox NIOS, Microsoft IPAM" },
  { code: "ADVW", name: "Adventure Works", domain: "adventure-works.example", sites: 70, platforms: "Infoblox NIOS, Microsoft IPAM" },
  { code: "TLSP", name: "Tailspin Toys", domain: "tailspin.example", sites: 50, platforms: "Infoblox NIOS, Microsoft IPAM" },
  { code: "WDGB", name: "Woodgrove Bank", domain: "woodgrove.example", sites: 40, platforms: "Infoblox NIOS, Microsoft IPAM" },
  { code: "LTWH", name: "Litware Health", domain: "litware.example", sites: 30, platforms: "Infoblox NIOS, Microsoft IPAM" },
  { code: "PRSW", name: "Proseware Logistics", domain: "proseware.example", sites: 20, platforms: "Infoblox NIOS, Microsoft IPAM" }
];

/**
 * Every injected issue, with the module that shows it. Counts per company land in the import run as
 * info issues "SCENARIO_<code>", so a test or a person can compare "injected" with "detected".
 */
export const SCENARIOS = {
  A_WITHOUT_PTR: "M07/M05.7 forward record with no reverse record",
  PTR_WITHOUT_A: "M07/M05.7 reverse record naming a host that does not resolve",
  FORWARD_REVERSE_MISMATCH: "M07/M05.7 reverse record naming a host that resolves elsewhere",
  OUTSIDE_SUBNETS: "M05.7 stale DNS record pointing outside every subnet",
  NOT_IN_IPAM: "M05.7 address in DNS but with no IPAM record or reservation",
  IP_CONFLICT_ACROSS_PLATFORMS: "M05.4 same address in Infoblox and Microsoft with different MAC addresses",
  DUPLICATE_SUBNET_ACROSS_PLATFORMS: "M05.4 same subnet defined in both platforms (migration in progress)",
  NESTED_NETWORK: "M05.4 network defined inside another network (not a container)",
  DUPLICATE_MAC: "M06.5 one MAC address on several IP addresses",
  SUBNET_FULL: "M05.1/M12 subnet at 90% or more",
  SUBNET_UNUSED: "M05.5 subnet with no address in use (reclamation candidate)",
  DHCP_RANGE_OUTSIDE_SUBNET: "M06.4 DHCP range crossing its subnet boundary",
  DHCP_RANGE_OVERLAP: "M06.4 two DHCP ranges overlapping",
  RESERVATION_IN_POOL: "M06.2 fixed address or reservation inside a dynamic pool",
  CNAME_DANGLING: "M07.3 CNAME pointing to a name that does not exist",
  ZONE_EMPTY: "M07.1 zone with no records",
  ZONE_UNSIGNED_PUBLIC: "M07.4 public zone without DNSSEC",
  IPV6_NO_DNS: "M05.6 IPv6 subnet with addresses but no AAAA records"
} as const;
export type ScenarioCode = keyof typeof SCENARIOS;

const ROLES: readonly [string, number, number][] = [
  // role, prefix length, share of capacity typically in use
  ["Users", 23, 0.55], ["Wi-Fi", 23, 0.45], ["Voice", 24, 0.35], ["Servers", 26, 0.7], ["Printers", 27, 0.4], ["Management", 27, 0.6],
  ["IoT", 25, 0.3], ["CCTV", 26, 0.5], ["Guest", 24, 0.2], ["DMZ", 27, 0.5], ["Storage", 28, 0.6], ["OOB", 28, 0.5]
];
const POOL_ROLES = new Set(["Users", "Wi-Fi", "Voice", "Guest", "IoT"]);

function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
}

const ip4 = (a: number, b: number, c: number, d: number) => `${a}.${b}.${c}.${d}`;
const ptrOf = (ip: string) => `${ip.split(".").reverse().join(".")}.in-addr.arpa`;

export interface DemoSource { source: string; result: ImportResult }

/** Builds the two platform snapshots of one company. `scale` multiplies the number of sites (1 = default). */
export function demoCompanySnapshots(company: DemoCompany, opts: { seed?: number; scale?: number } = {}): DemoSource[] {
  const r = rng((opts.seed ?? 7) + [...company.code].reduce((a, ch) => a * 31 + ch.charCodeAt(0), 0));
  const pick = <T>(xs: readonly T[]): T => xs[Math.floor(r() * xs.length)]!;
  const mac = () => Array.from({ length: 6 }, (_, i) => Math.floor(r() * 256) & (i === 0 ? 0xfe : 0xff)).map(b => b.toString(16).padStart(2, "0")).join(":");
  const sites = Math.max(1, Math.round(company.sites * (opts.scale ?? 1)));
  const ib = emptySnapshot("infoblox-nios");
  const ms = emptySnapshot("microsoft-ipam");
  const counts: Record<ScenarioCode, number> = Object.fromEntries(Object.keys(SCENARIOS).map(k => [k, 0])) as Record<ScenarioCode, number>;
  const hit = (code: ScenarioCode, n = 1) => { counts[code] += n; };
  const domain = company.domain;
  const ref = { file: `demo:${company.code}`, line: 0 };
  const usedMacs: string[] = [];
  let lastForward = "";

  const zoneSnap = (s: Snapshot) => s.zones;
  zoneSnap(ib).push({ fqdn: domain, kind: "authoritative", signed: false, ref }, { fqdn: `corp.${domain}`, kind: "authoritative", ref },
    { fqdn: "10.in-addr.arpa", kind: "reverse", ref }, { fqdn: `partners.${domain}`, kind: "delegated", ref });
  hit("ZONE_UNSIGNED_PUBLIC");
  zoneSnap(ms).push({ fqdn: `ad.${domain}`, kind: "authoritative", signed: false, ref }, { fqdn: `_msdcs.ad.${domain}`, kind: "authoritative", ref });
  ms.records.push({ name: `ad.${domain}`, type: "TXT", value: "managed by Active Directory", zone: `ad.${domain}`, servers: ["dc01.example.net"], ref },
    { name: `_ldap._tcp.dc._msdcs.ad.${domain}`, type: "SRV", value: `0 100 389 dc01.ad.${domain}`, zone: `_msdcs.ad.${domain}`, servers: ["dc01.example.net"], ref });
  for (let z = 0; z < 3; z++) { zoneSnap(ib).push({ fqdn: `legacy${z + 1}.${domain}`, kind: "authoritative", ref }); hit("ZONE_EMPTY"); }

  for (let s = 0; s < sites; s++) {
    const site = `Site ${String(s + 1).padStart(3, "0")}`;
    const country = pick(["GB", "BR", "US", "PT", "DE", "SG", "IN", "AU"]);
    // Sites 0..199 live in 10.<s>.0.0/16; above that, 172.16.0.0/12 space.
    const [o1, o2] = s < 200 ? [10, s] : [172, 16 + Math.floor((s - 200) / 256)];
    const migrating = r() < 0.3; // also present in Microsoft IPAM
    const target = migrating && r() < 0.5 ? ms : ib; // some migrated sites only remain in Microsoft
    const attrs = { Site: site, Country: country };
    target.subnets.push({ network: `${o1}.${o2}.0.0/16`, kind: "container", name: `${site} block`, attributes: attrs, ref });
    if (migrating && target === ib) { ms.subnets.push({ network: `${o1}.${o2}.0.0/16`, kind: "container", name: `${site} block`, attributes: attrs, ref }); }

    let third = 0; // one /16 per site keeps the plan readable
    ROLES.forEach(([role, len, typical], ri) => {
      const size = 2 ** (32 - len);
      const blocks = Math.max(1, Math.floor(size / 256));
      const startThird = third;
      const network = `${ip4(o1, o2, third, 0)}/${len}`;
      const vlan = String(100 + ri * 10 + (s % 10));
      const name = `${role} ${site}`;
      target.subnets.push({ network, kind: "network", name, vlan, attributes: { ...attrs, Role: role }, ref });
      const dup = migrating && target === ib && r() < 0.6;
      if (dup) { ms.subnets.push({ network, kind: "network", name: `Subnet_${network}_${role}_${site.replace(" ", "")}`, vlan, attributes: { ...attrs, Role: role }, ref }); hit("DUPLICATE_SUBNET_ACROSS_PLATFORMS"); }

      // Utilisation: mostly typical, some full, some empty.
      const roll = r();
      let full = false;
      let share = Math.min(0.97, Math.max(0, typical + (r() - 0.5) * 0.4));
      if (roll < 0.04) { share = 0; hit("SUBNET_UNUSED"); }
      else if (roll > 0.94) { share = 0.92 + r() * 0.06; full = true; hit("SUBNET_FULL"); }
      const usable = size - 2;
      // Volumes stay bounded (220 hosts) except for subnets that must really be full.
      const hosts = share === 0 ? 0 : Math.max(1, Math.min(usable, Math.round(usable * share), full ? usable : 220));
      const firstHost = (k: number) => { const off = k + 1; return ip4(o1, o2, startThird + Math.floor(off / 256), off % 256); };

      // DHCP pools for client roles: the upper part of the subnet.
      let poolStart = -1, poolEnd = -1;
      if (POOL_ROLES.has(role) && size >= 64) {
        poolStart = Math.floor(usable * 0.3); poolEnd = usable - 1;
        let start = firstHost(poolStart), end = firstHost(poolEnd);
        if (r() < 0.02) { end = ip4(o1, o2, startThird + blocks, 20); hit("DHCP_RANGE_OUTSIDE_SUBNET"); }
        target.ranges.push({ start, end, kind: "dhcp", name: `${name} pool`, scope: network, servers: target === ib ? ["ib-dhcp-01.example.net", "ib-dhcp-02.example.net"] : ["dhcp01.example.net", "dhcp02.example.net"], ref });
        if (r() < 0.015) { start = firstHost(poolStart + 10); end = firstHost(poolStart + 40); target.ranges.push({ start, end, kind: "dhcp", name: `${name} pool (old)`, scope: network, servers: [], ref }); hit("DHCP_RANGE_OVERLAP"); }
      }

      const v6 = r() < 0.15;
      if (v6) {
        const v6net = `2001:db8:${(o2 * 16 + (ri % 16)).toString(16)}:${(s % 65536).toString(16)}::/64`;
        target.subnets.push({ network: v6net, kind: "network", name: `${name} IPv6`, vlan, attributes: { ...attrs, Role: role }, ref });
        const base = v6net.replace("::/64", "::");
        for (let k = 1; k <= 8; k++) target.addresses.push({ ip: `${base}${k.toString(16)}`, kind: "ipam", hostname: `${role.toLowerCase()}-v6-${s + 1}-${k}`, ref });
        if (r() < 0.6) hit("IPV6_NO_DNS");
        else for (let k = 1; k <= 8; k++) target.records.push({ name: `${role.toLowerCase()}-v6-${s + 1}-${k}.corp.${domain}`, type: "AAAA", value: `${base}${k.toString(16)}`, zone: `corp.${domain}`, servers: [], ref });
      }

      for (let k = 0; k < hosts; k++) {
        const ip = firstHost(k);
        const host = `${role.toLowerCase().replace(/[^a-z]/g, "")}-${String(s + 1).padStart(3, "0")}-${k + 1}`;
        const fqdn = `${host}.corp.${domain}`;
        const inPool = poolStart >= 0 && k >= poolStart && k <= poolEnd;
        const m = mac();
        const x = r();
        let addrMac = m;
        // IPAM / DHCP record (missing on purpose for NOT_IN_IPAM; never in subnets that must be full)
        const notInIpam = !full && x < 0.04;
        let duplicateMac = false;
        if (!notInIpam && usedMacs.length > 50 && r() < 0.002) { addrMac = usedMacs.splice(Math.floor(r() * usedMacs.length), 1)[0]!; duplicateMac = true; }
        if (!notInIpam) {
          const kind = inPool ? "reservation" : role === "Servers" || role === "DMZ" ? "fixed" : "ipam";
          target.addresses.push({ ip, kind, mac: addrMac, hostname: host, ref });
          if (duplicateMac) hit("DUPLICATE_MAC"); else if (usedMacs.length < 5000) usedMacs.push(m);
          if (inPool && kind === "reservation" && r() < 0.05) hit("RESERVATION_IN_POOL");
          if (dup) {
            const conflict = r() < 0.01;
            ms.addresses.push({ ip, kind: "ipam", mac: conflict ? mac() : addrMac, hostname: host.toUpperCase(), ref });
            if (conflict) hit("IP_CONFLICT_ACROSS_PLATFORMS");
          }
        }
        // DNS: most static roles have A + PTR; clients only sometimes.
        const hasA = notInIpam || !POOL_ROLES.has(role) || r() < 0.35;
        if (hasA) {
          target.records.push({ name: fqdn, type: "A", value: ip, zone: `corp.${domain}`, servers: [], ref });
          if (notInIpam) hit("NOT_IN_IPAM");
          const y = r();
          if (y < 0.12) hit("A_WITHOUT_PTR");
          else if (y < 0.135 && lastForward) {
            // Reverse record names another host that resolves elsewhere.
            target.records.push({ name: ptrOf(ip), type: "PTR", value: lastForward, zone: "10.in-addr.arpa", servers: [], ref });
            hit("FORWARD_REVERSE_MISMATCH");
          } else target.records.push({ name: ptrOf(ip), type: "PTR", value: fqdn, zone: "10.in-addr.arpa", servers: [], ref });
          lastForward = fqdn;
        } else if (r() < 0.02) {
          target.records.push({ name: ptrOf(ip), type: "PTR", value: `ghost-${host}.corp.${domain}`, zone: "10.in-addr.arpa", servers: [], ref });
          hit("PTR_WITHOUT_A");
        }
        if (r() < 0.01 && hasA) {
          const alias = `app-${host}.${domain}`;
          if (r() < 0.25) { target.records.push({ name: alias, type: "CNAME", value: `missing-${host}.corp.${domain}`, zone: domain, servers: [], ref }); hit("CNAME_DANGLING"); }
          else target.records.push({ name: alias, type: "CNAME", value: fqdn, zone: domain, servers: [], ref });
        }
      }
      // A network defined inside this one (misconfiguration).
      if (len <= 24 && r() < 0.01) { target.subnets.push({ network: `${ip4(o1, o2, startThird, 0)}/${len + 1}`, kind: "network", name: `${name} (old split)`, attributes: attrs, ref }); hit("NESTED_NETWORK"); }
      third += blocks;
    });
  }

  // Stale DNS pointing outside every subnet (decommissioned networks).
  const stale = 20 + Math.floor(r() * 200);
  for (let i = 0; i < stale; i++) ib.records.push({ name: `old-app-${i + 1}.${domain}`, type: "A", value: ip4(192, 168, 200 + (i % 50), 1 + (i % 250)), zone: domain, servers: [], ref });
  hit("OUTSIDE_SUBNETS", stale);
  // Typical extra records so DNS volumes look real.
  ib.records.push({ name: domain, type: "MX", value: `10 mail.${domain}`, zone: domain, servers: [], ref }, { name: domain, type: "TXT", value: "v=spf1 -all", zone: domain, servers: [], ref });

  const scenarioIssues: ImportIssue[] = (Object.keys(counts) as ScenarioCode[]).filter(k => counts[k] > 0)
    .map(k => ({ severity: "info", code: `SCENARIO_${k}`, message: `Injected on purpose: ${SCENARIOS[k]}`, count: counts[k] }));
  const result = (snap: Snapshot, withScenarios: boolean): ImportResult => {
    const n = (k: "subnets" | "ranges" | "addresses" | "records" | "zones") => snap[k].length;
    const stats = Object.fromEntries((["subnets", "ranges", "addresses", "records", "zones"] as const).map(k => [`demo:${k}`, { read: n(k), imported: n(k), merged: 0, skipped: 0 }]));
    return { snapshot: snap, stats, issues: withScenarios ? scenarioIssues : [] };
  };
  return [
    { source: `infoblox-nios:${company.code.toLowerCase()}-demo`, result: result(ib, true) },
    { source: `microsoft-ipam:${company.code.toLowerCase()}-demo`, result: result(ms, false) }
  ];
}
