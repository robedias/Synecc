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
  IPV6_NO_DNS: "M05.6 IPv6 subnet with addresses but no AAAA records",
  DEVICE_END_OF_LIFE: "M09.3 device model past vendor end of support",
  LICENCE_EXPIRING: "M19.5 licence or support contract expiring within 60 days",
  LICENCE_EXPIRED: "M19.5 licence or support contract already expired",
  DEVICE_DOWN: "M09.1 device not responding",
  SITE_ATTRIBUTE_CONFLICT: "M09.2 objects of one site disagreeing on its country",
  NETWORK_WITHOUT_SITE: "M05.8 network with no site attribute anywhere above it",
  DEVICE_SITE_MISMATCH: "M09.2 device declaring a site other than the one its management subnet belongs to",
  DHCP_ROUTER_OUTSIDE_SUBNET: "M06.3 DHCP option 3 (routers) pointing outside the scope's subnet",
  DHCP_LEASE_CONFLICT: "M06.5 active lease for another MAC on a reserved address",
  DHCP_RANGE_FULL: "M06.1 DHCP pool filled by leases (at least this many; full subnets add more)",
  DNS_RECORD_STALE: "M07.2 dynamic record not refreshed within the zone aging intervals",
  DHCP_OPTION_DRIFT: "M06.3 scope option overriding the server value (DNS servers on guest scopes, old domain name)",
  DHCP_FAILOVER_DEGRADED: "M06.4 DHCP failover relationship not in normal state",
  CMDB_NAME_MISMATCH: "M04.6 CMDB name different from the DNS name of the address",
  CMDB_OUTSIDE_SUBNETS: "M04.6 CMDB item with an address in no known network",
  CMDB_NOT_IN_IPAM: "M04.6 CMDB item whose address IPAM does not record"
} as const;
export type ScenarioCode = keyof typeof SCENARIOS;

const ROLES: readonly [string, number, number][] = [
  // role, prefix length, share of capacity typically in use
  ["Users", 23, 0.55], ["Wi-Fi", 23, 0.45], ["Voice", 24, 0.35], ["Servers", 26, 0.7], ["Printers", 27, 0.4], ["Management", 27, 0.6],
  ["IoT", 25, 0.3], ["CCTV", 26, 0.5], ["Guest", 24, 0.2], ["DMZ", 27, 0.5], ["Storage", 28, 0.6], ["OOB", 28, 0.5]
];
const POOL_ROLES = new Set(["Users", "Wi-Fi", "Voice", "Guest", "IoT"]);

/** Fictional geography for the location tree: region, country, state or province, cities. */
const GEO: readonly { region: string; country: string; state: string; cities: readonly string[] }[] = [
  { region: "EMEA", country: "GB", state: "England", cities: ["London", "Manchester", "Birmingham"] },
  { region: "EMEA", country: "GB", state: "Scotland", cities: ["Edinburgh", "Glasgow"] },
  { region: "EMEA", country: "PT", state: "Lisboa", cities: ["Lisbon", "Sintra"] },
  { region: "EMEA", country: "PT", state: "Porto", cities: ["Porto"] },
  { region: "EMEA", country: "DE", state: "Bavaria", cities: ["Munich", "Nuremberg"] },
  { region: "EMEA", country: "DE", state: "Berlin", cities: ["Berlin"] },
  { region: "AMER", country: "US", state: "New York", cities: ["New York", "Buffalo"] },
  { region: "AMER", country: "US", state: "California", cities: ["San Jose", "Los Angeles"] },
  { region: "AMER", country: "US", state: "Texas", cities: ["Austin", "Dallas"] },
  { region: "AMER", country: "BR", state: "Sao Paulo", cities: ["Sao Paulo", "Campinas"] },
  { region: "AMER", country: "BR", state: "Rio de Janeiro", cities: ["Rio de Janeiro"] },
  { region: "APAC", country: "SG", state: "Singapore", cities: ["Singapore"] },
  { region: "APAC", country: "IN", state: "Karnataka", cities: ["Bengaluru"] },
  { region: "APAC", country: "IN", state: "Maharashtra", cities: ["Mumbai", "Pune"] },
  { region: "APAC", country: "AU", state: "New South Wales", cities: ["Sydney"] },
  { region: "APAC", country: "AU", state: "Victoria", cities: ["Melbourne"] }
];
const STREETS = ["High Street", "Station Road", "Market Square", "Harbour Way", "Park Avenue", "Innovation Drive", "Riverside", "Main Street"];
const LEASE_SECONDS: Record<string, number> = { Users: 86400, "Wi-Fi": 28800, Voice: 172800, Guest: 3600, IoT: 604800 };

function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
}

const ip4 = (a: number, b: number, c: number, d: number) => `${a}.${b}.${c}.${d}`;
const ptrOf = (ip: string) => `${ip.split(".").reverse().join(".")}.in-addr.arpa`;

export interface DemoSource { source: string; result: ImportResult }
type DemoDeviceRole = "router" | "firewall" | "switch" | "wlc";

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
  // Locations, DHCP options and leases use their own random stream so the older scenarios stay exactly as they were.
  const rl = rng((opts.seed ?? 7) * 7919 + [...company.code].reduce((a, ch) => a * 37 + ch.charCodeAt(0), 11));
  const pickL = <T>(xs: readonly T[]): T => xs[Math.floor(rl() * xs.length)]!;
  const macL = () => Array.from({ length: 6 }, (_, i) => Math.floor(rl() * 256) & (i === 0 ? 0xfe : 0xff)).map(b => b.toString(16).padStart(2, "0")).join(":");
  const now = Date.now();
  const iso = (ms: number) => new Date(ms).toISOString();
  const siteGeo: { geo: (typeof GEO)[number]; city: string; buildings: string[] }[] = [];
  // CMDB: servers and DMZ hosts are configuration items (M04.6).
  const cmdb = emptySnapshot("cmdb");
  cmdb.cmdbItems = [];
  const msSite = (site: string) => site.toUpperCase().replace(" ", "-");
  for (const s of [ib, ms]) {
    const server = s === ib ? "ib-dhcp-01.example.net" : "dhcp01.example.net";
    (s.options ??= []).push(
      { level: "server", target: server, server, code: 6, name: "domain-name-servers", value: "10.0.0.53, 10.0.1.53", ref },
      { level: "server", target: server, server, code: 15, name: "domain-name", value: `corp.${domain}`, ref },
      { level: "server", target: server, server, code: 42, name: "ntp-servers", value: "10.0.0.123", ref },
      { level: "class", target: "Cisco IP Phone", vendorClass: "Cisco Systems, Inc. IP Phone", code: 150, name: "tftp-server-address", value: "10.0.0.69", ref });
    s.leases ??= [];
  }
  // DHCP and DNS servers with their failover relationships; some companies have a partner down.
  const degraded = rl() < 0.35;
  if (degraded) hit("DHCP_FAILOVER_DEGRADED");
  ib.servers = [
    { name: "ib-dhcp-01.example.net", roles: ["dhcp"], version: "NIOS 9.0.4", failover: { name: "ib-failover", partner: "ib-dhcp-02.example.net", mode: "load-balance", state: "normal" } },
    { name: "ib-dhcp-02.example.net", roles: ["dhcp"], version: "NIOS 9.0.4", failover: { name: "ib-failover", partner: "ib-dhcp-01.example.net", mode: "load-balance", state: "normal" } },
    { name: "ib-dns-01.example.net", roles: ["dns"], version: "NIOS 9.0.4" }];
  ms.servers = [
    { name: "dhcp01.example.net", roles: ["dhcp"], version: "Windows Server 2022", failover: { name: "ms-failover", partner: "dhcp02.example.net", mode: "HotStandby", state: "normal" } },
    { name: "dhcp02.example.net", roles: ["dhcp"], version: "Windows Server 2019", failover: { name: "ms-failover", partner: "dhcp01.example.net", mode: "HotStandby", state: degraded ? "partner-down" : "normal" } },
    { name: "dc01.example.net", roles: ["dns"], version: "Windows Server 2022" }];

  const zoneSnap = (s: Snapshot) => s.zones;
  zoneSnap(ib).push({ fqdn: domain, kind: "authoritative", signed: false, ref, soaSerial: 2026112601, primaryServers: ["ib-dns-01.example.net"] },
    { fqdn: `corp.${domain}`, kind: "authoritative", ref, soaSerial: 2026112602, primaryServers: ["ib-dns-01.example.net"] },
    { fqdn: "10.in-addr.arpa", kind: "reverse", ref }, { fqdn: `partners.${domain}`, kind: "delegated", ref });
  hit("ZONE_UNSIGNED_PUBLIC");
  zoneSnap(ms).push({ fqdn: `ad.${domain}`, kind: "authoritative", signed: false, ref, dynamicUpdate: "Secure", adIntegrated: true, agingEnabled: true, noRefreshHours: 168, refreshHours: 168 },
    { fqdn: `_msdcs.ad.${domain}`, kind: "authoritative", ref, dynamicUpdate: "Secure", adIntegrated: true });
  ms.records.push({ name: `ad.${domain}`, type: "TXT", value: "managed by Active Directory", zone: `ad.${domain}`, servers: ["dc01.example.net"], ref },
    { name: `_ldap._tcp.dc._msdcs.ad.${domain}`, type: "SRV", value: `0 100 389 dc01.ad.${domain}`, zone: `_msdcs.ad.${domain}`, servers: ["dc01.example.net"], ref });
  for (let z = 0; z < 3; z++) { zoneSnap(ib).push({ fqdn: `legacy${z + 1}.${domain}`, kind: "authoritative", ref }); hit("ZONE_EMPTY"); }

  for (let s = 0; s < sites; s++) {
    const site = `Site ${String(s + 1).padStart(3, "0")}`;
    pick(["GB", "BR", "US", "PT", "DE", "SG", "IN", "AU"]); // kept so the random stream of the original scenarios does not move
    const geo = pickL(GEO);
    const city = pickL(geo.cities);
    const campus = rl() < 0.1;
    const buildings = campus ? [`${company.code}-B${s + 1}-1`, `${company.code}-B${s + 1}-2`] : [`${company.code}-B${s + 1}-1`];
    const address = `${1 + Math.floor(rl() * 240)} ${pickL(STREETS)}, ${city}`;
    siteGeo[s] = { geo, city, buildings };
    const conflictRole = rl() < 0.03 ? Math.floor(rl() * ROLES.length) : -1;
    if (conflictRole >= 0) hit("SITE_ATTRIBUTE_CONFLICT");
    // Sites 0..199 live in 10.<s>.0.0/16; above that, 172.16.0.0/12 space.
    const [o1, o2] = s < 200 ? [10, s] : [172, 16 + Math.floor((s - 200) / 256)];
    const migrating = r() < 0.3; // also present in Microsoft IPAM
    const target = migrating && r() < 0.5 ? ms : ib; // some migrated sites only remain in Microsoft
    // Infoblox carries the whole location as extensible attributes on the site container; networks only say
    // site, building and role, and inherit the rest. Microsoft IPAM uses its own custom field names.
    const ibContainer = { Region: geo.region, Country: geo.country, State: geo.state, City: city, Site: site, Building_ID: buildings[0]!, Site_Address: address };
    const msContainer = { Geo: geo.region, SiteName: msSite(site), CountryCode: geo.country, Province: geo.state, City: city, Building: buildings[0]! };
    const attrsFor = (snap: Snapshot) => (snap === ib ? ibContainer : msContainer);
    const netAttrs = (snap: Snapshot, role: string, ri: number, mayConflict = true): Record<string, string> => {
      const b = buildings[ri % buildings.length]!;
      const base: Record<string, string> = snap === ib ? { Site: site, Building_ID: b, Role: role } : { SiteName: msSite(site), Building: b, Role: role };
      if (mayConflict && ri === conflictRole) base[snap === ib ? "Country" : "CountryCode"] = geo.country === "GB" ? "IE" : "GB";
      return base;
    };
    const attrs = attrsFor(target);
    target.subnets.push({ network: `${o1}.${o2}.0.0/16`, kind: "container", name: `${site} block`, attributes: attrs, ref });
    if (migrating && target === ib) { ms.subnets.push({ network: `${o1}.${o2}.0.0/16`, kind: "container", name: `${site} block`, attributes: msContainer, ref }); }

    let third = 0; // one /16 per site keeps the plan readable
    ROLES.forEach(([role, len, typical], ri) => {
      const size = 2 ** (32 - len);
      const blocks = Math.max(1, Math.floor(size / 256));
      const startThird = third;
      const network = `${ip4(o1, o2, third, 0)}/${len}`;
      const vlan = String(100 + ri * 10 + (s % 10));
      const name = `${role} ${site}`;
      target.subnets.push({ network, kind: "network", name, vlan, attributes: netAttrs(target, role, ri), ref });
      const dup = migrating && target === ib && r() < 0.6;
      if (dup) { ms.subnets.push({ network, kind: "network", name: `Subnet_${network}_${role}_${site.replace(" ", "")}`, vlan, attributes: netAttrs(ms, role, ri, false), ref }); hit("DUPLICATE_SUBNET_ACROSS_PLATFORMS"); }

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
        target.subnets.push({ network: v6net, kind: "network", name: `${name} IPv6`, vlan, attributes: { ...(target === ib ? { Site: site } : { SiteName: msSite(site) }), Role: role }, ref });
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
          // Reserved clients usually hold a lease for their own MAC; a few show another client on the address.
          if (inPool && kind === "reservation") {
            const clash = rl() < 0.004;
            if (clash) hit("DHCP_LEASE_CONFLICT");
            if (clash || rl() < 0.5) target.leases!.push({ ip, mac: clash ? macL() : addrMac, hostname: clash ? `unknown-${s + 1}-${k + 1}` : host, state: "active",
              starts: iso(now - 3600000 * (1 + Math.floor(rl() * 20))), ends: iso(now + 1000 * (LEASE_SECONDS[role] ?? 86400)), server: target === ib ? "ib-dhcp-01.example.net" : "dhcp01.example.net", ref });
          }
          if (dup) {
            const conflict = r() < 0.01;
            ms.addresses.push({ ip, kind: "ipam", mac: conflict ? mac() : addrMac, hostname: host.toUpperCase(), ref });
            if (conflict) hit("IP_CONFLICT_ACROSS_PLATFORMS");
          }
        }
        if (role === "Servers" || role === "DMZ") {
          const renamed = rl() < 0.02;
          if (renamed) hit("CMDB_NAME_MISMATCH");
          if (notInIpam) hit("CMDB_NOT_IN_IPAM");
          cmdb.cmdbItems!.push({ ciKey: `CI${company.code}${String(cmdb.cmdbItems!.length + 1).padStart(6, "0")}`, name: renamed ? `old-${host}` : host, ciClass: role === "DMZ" ? "cmdb_ci_web_server" : "cmdb_ci_server",
            ip, mac: addrMac, fqdn: renamed ? undefined : fqdn, site, owner: pickL(["Infrastructure", "Applications", "Security"]), environment: pickL(["Production", "Production", "Test", "Development"]),
            os: pickL(["Windows Server 2022", "Windows Server 2019", "Red Hat Enterprise Linux 9", "Ubuntu 22.04"]), status: "Operational", ref });
        }
        // DNS: most static roles have A + PTR; clients only sometimes.
        const hasA = notInIpam || !POOL_ROLES.has(role) || r() < 0.35;
        if (hasA) {
          // Microsoft clients register themselves (DDNS); a few stopped refreshing long ago.
          const ddns = target === ms && POOL_ROLES.has(role) && !notInIpam;
          const stale = ddns && rl() < 0.03;
          if (stale) hit("DNS_RECORD_STALE");
          target.records.push({ name: fqdn, type: "A", value: ip, zone: `corp.${domain}`, servers: [], ref,
            ...(ddns ? { dynamic: true, agingTimestamp: iso(now - 86400000 * (stale ? 20 + Math.floor(rl() * 70) : Math.floor(rl() * 5))) } : {}) });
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
      // DHCP options on the scope and dynamic leases above the static part of the pool.
      if (poolStart >= 0) {
        const gw = ip4(o1, o2, startThird, 1);
        const wrongGw = rl() < 0.02;
        if (wrongGw) hit("DHCP_ROUTER_OUTSIDE_SUBNET");
        const server = target === ib ? "ib-dhcp-01.example.net" : "dhcp01.example.net";
        target.options!.push(
          { level: "network", network, target: network, server, code: 3, name: "routers", value: wrongGw ? ip4(o1, o2, startThird + blocks, 1) : gw, ref },
          { level: "network", network, target: network, server, code: 51, name: "dhcp-lease-time", value: String(LEASE_SECONDS[role] ?? 86400), ref });
        if (role === "Voice") target.options!.push({ level: "network", network, target: network, server, code: 66, name: "tftp-server-name", value: `tftp.corp.${domain}`, ref });
        if (role === "Wi-Fi") target.options!.push({ level: "network", network, target: network, server, vendorClass: "Cisco AP", code: 43, name: "vendor-encapsulated-options", value: `f1:04:${[o1, o2, 7, 20].map(n => n.toString(16).padStart(2, "0")).join(":")}`, ref });
        if (role === "Guest") { target.options!.push({ level: "network", network, target: network, server, code: 6, name: "domain-name-servers", value: "1.1.1.1, 9.9.9.9", ref }); hit("DHCP_OPTION_DRIFT"); }
        if (rl() < 0.01) { target.options!.push({ level: "network", network, target: network, server, code: 15, name: "domain-name", value: `corp.old-${domain}`, ref }); hit("DHCP_OPTION_DRIFT"); }
        if (hosts > 0) {
          const first = Math.max(hosts, poolStart);
          // A few pools are planted full: leases take every free address.
          const fill = rl() < 0.02 && first <= poolEnd;
          if (fill) hit("DHCP_RANGE_FULL");
          const count = fill ? poolEnd - first + 1 : Math.min(poolEnd - first + 1, 5 + Math.floor(rl() * 25));
          for (let j = 0; j < count; j++) {
            const expired = rl() < 0.15;
            const started = now - 1000 * Math.floor(rl() * (LEASE_SECONDS[role] ?? 86400)) - (expired ? 1000 * (LEASE_SECONDS[role] ?? 86400) : 0);
            target.leases!.push({ ip: firstHost(first + j), mac: macL(), hostname: `${role.toLowerCase().replace(/[^a-z]/g, "")}-${String(s + 1).padStart(3, "0")}-dyn${j + 1}`,
              state: expired ? "expired" : "active", starts: iso(started), ends: iso(started + 1000 * (LEASE_SECONDS[role] ?? 86400)), server, ref });
          }
        }
      }
      // A network defined inside this one (misconfiguration).
      if (len <= 24 && r() < 0.01) { target.subnets.push({ network: `${ip4(o1, o2, startThird, 0)}/${len + 1}`, kind: "network", name: `${name} (old split)`, attributes: attrs, ref }); hit("NESTED_NETWORK"); }
      third += blocks;
    });
  }

  // Lab networks created outside every site container and without any site attribute.
  const labs = 2 + Math.floor(rl() * 4);
  for (let i = 0; i < labs; i++) {
    ib.subnets.push({ network: `100.64.${i}.0/24`, kind: "network", name: `Lab ${i + 1}`, attributes: {}, ref });
    for (let k = 1; k <= 20; k++) ib.addresses.push({ ip: `100.64.${i}.${k + 9}`, kind: "ipam", hostname: `lab${i + 1}-host${k}`, ref });
  }
  hit("NETWORK_WITHOUT_SITE", labs);

  // CMDB items left behind for decommissioned networks.
  const orphans = 3 + Math.floor(rl() * 8);
  for (let i = 0; i < orphans; i++) cmdb.cmdbItems!.push({ ciKey: `CI${company.code}X${i + 1}`, name: `retired-app-${i + 1}`, ciClass: "cmdb_ci_server", ip: ip4(192, 168, 250, 10 + i), status: "Retired", ref });
  hit("CMDB_OUTSIDE_SUBNETS", orphans);

  // Stale DNS pointing outside every subnet (decommissioned networks).
  const stale = 20 + Math.floor(r() * 200);
  for (let i = 0; i < stale; i++) ib.records.push({ name: `old-app-${i + 1}.${domain}`, type: "A", value: ip4(192, 168, 200 + (i % 50), 1 + (i % 250)), zone: domain, servers: [], ref });
  hit("OUTSIDE_SUBNETS", stale);
  // Typical extra records so DNS volumes look real.
  ib.records.push({ name: domain, type: "MX", value: `10 mail.${domain}`, zone: domain, servers: [], ref }, { name: domain, type: "TXT", value: "v=spf1 -all", zone: domain, servers: [], ref });

  // Network devices (discovery source): routers, firewalls, switches and a WLC per site, on the Management subnet.
  const disc = emptySnapshot("discovery");
  disc.devices = [];
  const CATALOG: Record<string, { vendor: string; model: string; os: string; versions: string[]; eol: string }[]> = {
    router: [{ vendor: "Cisco", model: "ISR 4431", os: "IOS-XE", versions: ["17.9.4a", "17.6.5", "16.12.4"], eol: "2028-11-30" }, { vendor: "Juniper", model: "MX204", os: "Junos", versions: ["22.4R3", "21.2R3"], eol: "2029-06-30" }, { vendor: "Cisco", model: "ISR 4331", os: "IOS-XE", versions: ["16.9.8"], eol: "2025-05-31" }],
    firewall: [{ vendor: "Palo Alto Networks", model: "PA-3220", os: "PAN-OS", versions: ["10.2.9", "11.1.2"], eol: "2027-08-31" }, { vendor: "Fortinet", model: "FortiGate 100F", os: "FortiOS", versions: ["7.2.8", "7.4.3"], eol: "2030-01-31" }, { vendor: "Cisco", model: "ASA 5516-X", os: "ASA", versions: ["9.16.4"], eol: "2025-08-31" }],
    switch: [{ vendor: "Cisco", model: "Catalyst 9300-48P", os: "IOS-XE", versions: ["17.9.4a", "17.12.2"], eol: "2030-10-31" }, { vendor: "Aruba", model: "CX 6300M", os: "AOS-CX", versions: ["10.13.1", "10.11.1"], eol: "2031-04-30" }, { vendor: "Cisco", model: "Catalyst 2960-X", os: "IOS", versions: ["15.2(7)E9"], eol: "2027-10-31" }, { vendor: "HPE", model: "2530-48G", os: "ProCurve", versions: ["YA.16.11"], eol: "2024-11-30" }],
    wlc: [{ vendor: "Cisco", model: "Catalyst 9800-40", os: "IOS-XE", versions: ["17.9.5"], eol: "2031-01-31" }, { vendor: "Aruba", model: "7210 Controller", os: "ArubaOS", versions: ["8.10.0.9"], eol: "2026-01-31" }]
  };
  // Devices carry their country and building; a mislabelled device only carries the site it claims.
  // (The first argument keeps the random stream of the original data; its value is no longer used.)
  const deviceAttributes = (_legacy: string, wrongSite: boolean, s: number): Record<string, string> =>
    wrongSite ? {} : { Country: siteGeo[s]!.geo.country, Building_ID: siteGeo[s]!.buildings[0]! };
  const today = new Date();
  const isoDay = (offsetDays: number) => new Date(today.getTime() + offsetDays * 86400000).toISOString().slice(0, 10);
  for (let s = 0; s < sites; s++) {
    const o2 = s < 200 ? s : 16 + Math.floor((s - 200) / 256);
    const o1 = s < 200 ? 10 : 172;
    const site = `Site ${String(s + 1).padStart(3, "0")}`;
    const roles: DemoDeviceRole[] = ["router", "router", "firewall", "switch", "switch", ...(r() < 0.5 ? ["switch" as const] : []), "wlc"];
    roles.forEach((role, k) => {
      const model = pick(CATALOG[role]!);
      const host = `${site.toLowerCase().replace(" ", "")}-${role === "router" ? "rtr" : role === "firewall" ? "fw" : role === "switch" ? "sw" : "wlc"}${String(k + 1).padStart(2, "0")}`;
      const mgmtIp = ip4(o1, o2, 7, 1 + k); // Management subnet x.y.7.0/27
      const eolPast = model.eol < isoDay(0);
      if (eolPast) hit("DEVICE_END_OF_LIFE");
      const lic = r();
      const licenceExpiry = lic < 0.02 ? isoDay(-Math.floor(r() * 90) - 1) : lic < 0.08 ? isoDay(Math.floor(r() * 55) + 1) : isoDay(120 + Math.floor(r() * 900));
      if (lic < 0.02) hit("LICENCE_EXPIRED"); else if (lic < 0.08) hit("LICENCE_EXPIRING");
      const down = r() < 0.03;
      if (down) hit("DEVICE_DOWN");
      const ports = role === "switch" ? 12 : role === "router" ? 4 : 6;
      // A few devices were moved or mislabelled: they declare another site than their management subnet.
      const wrongSite = sites > 1 && rl() < 0.01;
      if (wrongSite) hit("DEVICE_SITE_MISMATCH");
      const declaredSite = wrongSite ? `Site ${String(((s + 1) % sites) + 1).padStart(3, "0")}` : site;
      disc.devices!.push({
        hostname: `${host}.corp.${domain}`, mgmtIp, role, vendor: model.vendor, model: model.model, os: model.os, osVersion: pick(model.versions),
        serial: `${model.vendor.slice(0, 3).toUpperCase()}${Math.floor(r() * 1e9).toString(36).toUpperCase()}`, site: declaredSite, status: down ? "down" : "up",
        lastSeen: new Date(today.getTime() - (down ? 3 + Math.floor(r() * 72) : 0) * 3600000).toISOString(), endOfLife: model.eol, licenceExpiry,
        attributes: deviceAttributes(pick(["GB", "BR", "US", "PT", "DE", "SG", "IN", "AU"]), wrongSite, s), ref,
        interfaces: [{ name: "mgmt0", ip: mgmtIp, mac: mac(), status: down ? "down" : "up", description: "Management" },
          ...Array.from({ length: ports }, (_, p) => ({ name: role === "switch" ? `GigabitEthernet1/0/${p + 1}` : `ethernet1/${p + 1}`, mac: mac(), vlan: String(100 + (p % 12) * 10 + (s % 10)),
            status: (r() < 0.15 ? "down" : r() < 0.05 ? "admin-down" : "up") as "up" | "down" | "admin-down", description: p === 0 ? "Uplink" : "" }))]
      });
    });
  }

  const scenarioIssues: ImportIssue[] = (Object.keys(counts) as ScenarioCode[]).filter(k => counts[k] > 0)
    .map(k => ({ severity: "info", code: `SCENARIO_${k}`, message: `Injected on purpose: ${SCENARIOS[k]}`, count: counts[k] }));
  const result = (snap: Snapshot, withScenarios: boolean): ImportResult => {
    const n = (k: "subnets" | "ranges" | "addresses" | "records" | "zones") => snap[k].length;
    const stats = Object.fromEntries((["subnets", "ranges", "addresses", "records", "zones"] as const).map(k => [`demo:${k}`, { read: n(k), imported: n(k), merged: 0, skipped: 0 }]));
    return { snapshot: snap, stats, issues: withScenarios ? scenarioIssues : [] };
  };
  return [
    { source: `infoblox-nios:${company.code.toLowerCase()}-demo`, result: result(ib, true) },
    { source: `microsoft-ipam:${company.code.toLowerCase()}-demo`, result: result(ms, false) },
    { source: `discovery:${company.code.toLowerCase()}-demo`, result: { snapshot: disc, stats: { "demo:devices": { read: disc.devices.length, imported: disc.devices.length, merged: 0, skipped: 0 } }, issues: [] } },
    { source: `cmdb:${company.code.toLowerCase()}-demo`, result: { snapshot: cmdb, stats: { "demo:ci": { read: cmdb.cmdbItems!.length, imported: cmdb.cmdbItems!.length, merged: 0, skipped: 0 } }, issues: [] } }
  ];
}
