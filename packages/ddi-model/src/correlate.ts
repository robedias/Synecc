/**
 * Network-to-endpoint correlation (catalogue M05.7).
 * Joins everything SyNECC knows about one IP address within one customer:
 *   subnet (longest prefix match) <-> IPAM / DHCP addresses <-> DNS A, AAAA and PTR records <-> CMDB items.
 * Then reports consistency findings (missing PTR, forward/reverse mismatch, IP outside every subnet, ...).
 * Pure and deterministic: callers pass rows of one customer only (row-level security already applied).
 */
import { bitsOf, formatAddress, parseAddress, parsePrefix, type Family } from "./prefix.js";

export interface SubnetRef { id: string; network: string; name?: string }
export interface AddressRecord { ip: string; kind: "ipam" | "lease" | "reservation" | "discovered"; source: string; mac?: string; hostname?: string; status?: string }
export interface DnsRecord { name: string; type: "A" | "AAAA" | "PTR"; value: string; source: string; zone?: string }
export interface CmdbItem { id: string; name: string; ip: string; ciClass?: string; owner?: string; status?: string; source: string }

export type FindingCode =
  | "A_WITHOUT_PTR"        // forward record exists, no PTR for the address
  | "PTR_WITHOUT_A"        // PTR exists, its name has no A/AAAA pointing back to the address
  | "FORWARD_REVERSE_MISMATCH" // both exist but the PTR name is not one of the forward names
  | "OUTSIDE_SUBNETS"      // address is in no known subnet
  | "NOT_IN_IPAM"          // address is in use (DNS, lease, CMDB) inside a known subnet but has no IPAM record or reservation
  | "CMDB_NAME_MISMATCH";  // CMDB item name matches none of the DNS names for the address

export interface Finding { code: FindingCode; severity: "info" | "warning"; message: string }

export interface Endpoint {
  ip: string;
  family: Family;
  subnetId?: string;
  addresses: AddressRecord[];
  forward: DnsRecord[];
  reverse: DnsRecord[];
  cmdb: CmdbItem[];
  /** Distinct host names from every source, lower case, no trailing dot. */
  names: string[];
  findings: Finding[];
}

export interface CorrelationInput {
  subnets: readonly SubnetRef[];
  addresses?: readonly AddressRecord[];
  dns?: readonly DnsRecord[];
  cmdb?: readonly CmdbItem[];
}

export interface CorrelationResult {
  endpoints: Endpoint[];
  bySubnet: Map<string, Endpoint[]>;
  /** Input rows that could not be parsed (bad IP, bad PTR name), so nothing is silently dropped. */
  rejected: { source: string; reason: string; value: string }[];
}

export const normalizeName = (n: string): string => n.trim().toLowerCase().replace(/\.$/, "");
const shortName = (n: string): string => normalizeName(n).split(".")[0] ?? "";

/** Converts a PTR owner name (1.2.0.10.in-addr.arpa or nibble ip6.arpa) to an address, or undefined. */
export function ptrToAddress(name: string): { family: Family; value: bigint } | undefined {
  const n = normalizeName(name);
  if (n.endsWith(".in-addr.arpa")) {
    const parts = n.slice(0, -".in-addr.arpa".length).split(".");
    if (parts.length !== 4) return undefined;
    try { return parseAddress(parts.reverse().join(".")); } catch { return undefined; }
  }
  if (n.endsWith(".ip6.arpa")) {
    const nibbles = n.slice(0, -".ip6.arpa".length).split(".");
    if (nibbles.length !== 32 || !nibbles.every(x => /^[0-9a-f]$/.test(x))) return undefined;
    return { family: 6, value: BigInt("0x" + nibbles.reverse().join("")) };
  }
  return undefined;
}

/** Longest-prefix-match index: one map per (family, prefix length), probed from the longest length down. */
class SubnetIndex {
  private readonly byLen = new Map<string, Map<bigint, string>>();
  private readonly lengths: Record<Family, number[]> = { 4: [], 6: [] };

  constructor(subnets: readonly SubnetRef[], rejected: CorrelationResult["rejected"]) {
    for (const s of subnets) {
      let p;
      try { p = parsePrefix(s.network, false); } catch (e) { rejected.push({ source: "subnet", reason: e instanceof Error ? e.message : "invalid prefix", value: s.network }); continue; }
      const key = `${p.family}/${p.length}`;
      let m = this.byLen.get(key);
      if (!m) { m = new Map(); this.byLen.set(key, m); this.lengths[p.family].push(p.length); }
      if (!m.has(p.network)) m.set(p.network, s.id);
    }
    this.lengths[4].sort((a, b) => b - a);
    this.lengths[6].sort((a, b) => b - a);
  }

  find(family: Family, value: bigint): string | undefined {
    const bits = bitsOf(family);
    for (const len of this.lengths[family]) {
      const mask = len === 0 ? 0n : ((1n << BigInt(len)) - 1n) << BigInt(bits - len);
      const hit = this.byLen.get(`${family}/${len}`)?.get(value & mask);
      if (hit) return hit;
    }
    return undefined;
  }
}

export function correlate(input: CorrelationInput): CorrelationResult {
  const rejected: CorrelationResult["rejected"] = [];
  const index = new SubnetIndex(input.subnets, rejected);
  const map = new Map<string, Endpoint>();

  const endpointFor = (family: Family, value: bigint): Endpoint => {
    const ip = formatAddress(value, family);
    let e = map.get(ip);
    if (!e) {
      e = { ip, family, subnetId: index.find(family, value), addresses: [], forward: [], reverse: [], cmdb: [], names: [], findings: [] };
      map.set(ip, e);
    }
    return e;
  };
  const parse = (ip: string, source: string) => {
    try { return parseAddress(ip.trim()); } catch (e) { rejected.push({ source, reason: e instanceof Error ? e.message : "invalid address", value: ip }); return undefined; }
  };

  for (const a of input.addresses ?? []) { const p = parse(a.ip, a.source); if (p) endpointFor(p.family, p.value).addresses.push(a); }
  for (const c of input.cmdb ?? []) { const p = parse(c.ip, c.source); if (p) endpointFor(p.family, p.value).cmdb.push(c); }
  for (const r of input.dns ?? []) {
    if (r.type === "PTR") {
      const p = ptrToAddress(r.name);
      if (!p) { rejected.push({ source: r.source, reason: "PTR owner name is not a reverse address", value: r.name }); continue; }
      endpointFor(p.family, p.value).reverse.push(r);
    } else {
      const p = parse(r.value, r.source);
      if (!p) continue;
      if ((r.type === "A") !== (p.family === 4)) { rejected.push({ source: r.source, reason: `${r.type} record holds an IPv${p.family} address`, value: `${r.name} ${r.value}` }); continue; }
      endpointFor(p.family, p.value).forward.push(r);
    }
  }

  // Forward names per address, to check PTR targets ("does that name point back here?").
  const forwardByName = new Map<string, Set<string>>();
  for (const e of map.values()) for (const f of e.forward) {
    const n = normalizeName(f.name);
    let s = forwardByName.get(n);
    if (!s) { s = new Set(); forwardByName.set(n, s); }
    s.add(e.ip);
  }

  for (const e of map.values()) {
    const fwd = new Set(e.forward.map(f => normalizeName(f.name)));
    const rev = new Set(e.reverse.map(r => normalizeName(r.value)));
    const names = new Set<string>([...fwd, ...rev]);
    for (const a of e.addresses) if (a.hostname) names.add(normalizeName(a.hostname));
    e.names = [...names].sort();
    const add = (code: FindingCode, severity: Finding["severity"], message: string) => e.findings.push({ code, severity, message });

    if (fwd.size && !rev.size) add("A_WITHOUT_PTR", "warning", `${[...fwd].join(", ")} resolves to ${e.ip} but there is no PTR record for ${e.ip}.`);
    for (const r of rev) {
      const back = forwardByName.get(r);
      if (!back) add("PTR_WITHOUT_A", "warning", `PTR for ${e.ip} names ${r}, which has no A/AAAA record.`);
      else if (!back.has(e.ip)) add("FORWARD_REVERSE_MISMATCH", "warning", `PTR for ${e.ip} names ${r}, but ${r} resolves to ${[...back].join(", ")}.`);
    }
    if (!e.subnetId) add("OUTSIDE_SUBNETS", "warning", `${e.ip} is not inside any known subnet.`);
    // A DHCP reservation counts as managed; leases, DNS-only and CMDB-only addresses do not.
    else if (!e.addresses.some(a => a.kind === "ipam" || a.kind === "reservation")) add("NOT_IN_IPAM", "info", `${e.ip} is in use but has no IPAM record or DHCP reservation.`);
    const dnsShort = new Set([...fwd, ...rev].map(shortName));
    for (const c of e.cmdb) {
      if (dnsShort.size && !dnsShort.has(shortName(c.name))) add("CMDB_NAME_MISMATCH", "info", `CMDB item ${c.name} has ${e.ip}, but DNS names it ${[...fwd, ...rev].join(", ")}.`);
    }
  }

  const endpoints = [...map.values()].sort((a, b) => a.family - b.family || (parseAddress(a.ip).value < parseAddress(b.ip).value ? -1 : 1));
  const bySubnet = new Map<string, Endpoint[]>();
  for (const e of endpoints) if (e.subnetId) {
    let list = bySubnet.get(e.subnetId);
    if (!list) { list = []; bySubnet.set(e.subnetId, list); }
    list.push(e);
  }
  return { endpoints, bySubnet, rejected };
}
