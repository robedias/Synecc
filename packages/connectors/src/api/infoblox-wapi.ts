/**
 * Infoblox NIOS WAPI connector (catalogue M04.2, read-only). Reads with paged GET requests:
 *   GET /wapi/<version>/<object>?_paging=1&_return_as_object=1&_max_results=N&_return_fields+=...
 * then follows next_page_id. Authentication: HTTP basic with a read-only API user (WAPI "API" permission,
 * read-only on the objects below). Maps every object into the vendor-neutral snapshot; nothing is written.
 */
import { canonicalIp, canonicalPrefix, lowerName, normalizeMac } from "../net.js";
import { emptySnapshot, Ledger, type DhcpLeaseItem, type DhcpOptionItem, type ImportResult, type SourceRef } from "../model.js";
import { ReadOnlyHttp, type HttpOptions } from "./http.js";

export interface WapiConfig {
  /** Grid Master, for example https://gm.example.net */
  host: string;
  version?: string;
  username: string;
  password: string;
  pageSize?: number;
  /** Limit to one network view / DNS view; all when omitted. */
  networkView?: string;
  dnsView?: string;
  http?: Partial<HttpOptions>;
}

type Ea = Record<string, { value?: unknown }>;
interface Page<T> { result: T[]; next_page_id?: string }

const OBJECTS = {
  networkcontainer: "network,network_view,comment,extattrs",
  network: "network,network_view,comment,extattrs,vlans,options",
  ipv6networkcontainer: "network,network_view,comment,extattrs",
  ipv6network: "network,network_view,comment,extattrs",
  range: "start_addr,end_addr,name,network_view,member,comment,options",
  fixedaddress: "ipv4addr,mac,name,network_view,comment,options",
  lease: "address,binding_state,hardware,client_hostname,uid,starts,ends,served_by,network_view",
  "record:host": "name,ipv4addrs,ipv6addrs,view,ttl,configure_for_dns",
  "record:a": "name,ipv4addr,view,ttl",
  "record:aaaa": "name,ipv6addr,view,ttl",
  "record:ptr": "name,ptrdname,view,ttl",
  "record:cname": "name,canonical,view,ttl",
  zone_auth: "fqdn,zone_format,view"
} as const;

/** NIOS DHCP options on a network, range or fixed address: { name, num, value, vendor_class, use_option }. */
type WapiOption = { name?: string; num?: number; value?: string; vendor_class?: string; use_option?: boolean };
const LEASE_STATE: Record<string, DhcpLeaseItem["state"]> = { ACTIVE: "active", FREE: "free", BACKUP: "backup", EXPIRED: "expired", ABANDONED: "abandoned", RELEASED: "free",
  RESET: "free", OFFERED: "active", STATIC: "reserved", DECLINED: "declined" };
const epoch = (v: unknown) => (typeof v === "number" && v > 0 ? new Date(v * 1000).toISOString() : undefined);

const eaToMap = (ea: Ea | undefined): Record<string, string> => {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(ea ?? {})) if (v && v.value !== undefined && v.value !== null) out[k] = String(v.value);
  return out;
};

export async function* wapiPages<T>(http: ReadOnlyHttp, base: string, object: string, fields: string, pageSize: number, filters: Record<string, string> = {}): AsyncGenerator<T[]> {
  let page: Page<T> = await http.getJson<Page<T>>(`${base}/${object}`, { _paging: 1, _return_as_object: 1, _max_results: pageSize, "_return_fields+": fields, ...filters });
  yield page.result ?? [];
  while (page.next_page_id) {
    page = await http.getJson<Page<T>>(`${base}/${object}`, { _page_id: page.next_page_id });
    yield page.result ?? [];
  }
}

export function wapiHttp(cfg: WapiConfig): ReadOnlyHttp {
  const token = Buffer.from(`${cfg.username}:${cfg.password}`, "utf8").toString("base64");
  return new ReadOnlyHttp({ ...cfg.http, baseUrl: cfg.host, headers: { ...cfg.http?.headers, authorization: `Basic ${token}` } });
}

/** Cheap read used by "Test connection": the grid object. */
export async function testWapi(cfg: WapiConfig): Promise<string> {
  const http = wapiHttp(cfg);
  const grids = await http.getJson<{ _ref: string; name?: string }[]>(`wapi/${cfg.version ?? "v2.12"}/grid`, { _return_fields: "name" });
  return `Connected to grid ${grids[0]?.name ?? grids[0]?._ref ?? "(unnamed)"}`;
}

export async function fetchWapi(cfg: WapiConfig): Promise<ImportResult & { requests: string[] }> {
  const http = wapiHttp(cfg);
  const base = `wapi/${cfg.version ?? "v2.12"}`;
  const size = cfg.pageSize ?? 1000;
  const snap = emptySnapshot("infoblox-nios");
  const ledger = new Ledger();
  const netFilter: Record<string, string> = cfg.networkView ? { network_view: cfg.networkView } : {};
  const dnsFilter: Record<string, string> = cfg.dnsView ? { view: cfg.dnsView } : {};
  snap.options = [];
  snap.leases = [];
  const options = (o: Record<string, unknown>, level: DhcpOptionItem["level"], at: { network?: string; ip?: string; target: string }, ref: SourceRef) => {
    for (const x of (Array.isArray(o.options) ? o.options : []) as WapiOption[]) {
      if (x.use_option === false || typeof x.num !== "number" || x.value === undefined) continue;
      snap.options!.push({ level, ...at, code: x.num, name: x.name, value: String(x.value), vendorClass: x.vendor_class || undefined, ref });
    }
  };

  for (const [object, fields] of Object.entries(OBJECTS)) {
    const isDns = object.startsWith("record:") || object === "zone_auth";
    let n = 0;
    for await (const rows of wapiPages<Record<string, unknown>>(http, base, object, fields, size, isDns ? dnsFilter : netFilter)) {
      for (const o of rows) {
        n++;
        const ref: SourceRef = { file: `wapi:${object}`, line: n };
        ledger.read(object);
        const str = (k: string) => (typeof o[k] === "string" ? (o[k] as string) : undefined);
        try {
          switch (object) {
            case "network": case "networkcontainer": case "ipv6network": case "ipv6networkcontainer": {
              const { cidr, hostBitsCleared } = canonicalPrefix(str("network") ?? "");
              if (hostBitsCleared) ledger.warn({ severity: "warning", code: "HOST_BITS_SET", message: `${str("network")} has host bits set; stored as ${cidr}.`, ref });
              const attributes = eaToMap(o.extattrs as Ea);
              const vlans = Array.isArray(o.vlans) ? (o.vlans as { id?: number }[]).map(v => v.id).filter(Boolean).join(",") : undefined;
              snap.subnets.push({ network: cidr, kind: object.endsWith("container") ? "container" : "network", name: str("comment"), comment: str("comment"), view: str("network_view"), vlan: vlans || attributes["VLAN"], attributes, ref });
              if (object === "network") options(o, "network", { network: cidr, target: cidr }, ref);
              break;
            }
            case "range": {
              const member = o.member as { name?: string; ipv4addr?: string } | undefined;
              const start = canonicalIp(str("start_addr") ?? ""), end = canonicalIp(str("end_addr") ?? "");
              snap.ranges.push({ start, end, kind: "dhcp", name: str("name") ?? str("comment"), view: str("network_view"), servers: member?.name ? [member.name] : [], ref });
              options(o, "range", { ip: start, target: `${start} - ${end}` }, ref);
              break;
            }
            case "fixedaddress": {
              const ip = canonicalIp(str("ipv4addr") ?? "");
              snap.addresses.push({ ip, kind: "fixed", mac: normalizeMac(str("mac")), hostname: str("name"), view: str("network_view"), comment: str("comment"), ref });
              options(o, "fixed", { ip, target: ip }, ref);
              break;
            }
            case "lease":
              snap.leases!.push({ ip: canonicalIp(str("address") ?? ""), mac: normalizeMac(str("hardware")), clientId: str("uid"), hostname: str("client_hostname"),
                state: LEASE_STATE[(str("binding_state") ?? "").toUpperCase()] ?? "unknown", starts: epoch(o.starts), ends: epoch(o.ends), server: str("served_by"), ref });
              break;
            case "record:host": {
              const fqdn = lowerName(str("name") ?? "");
              const v4 = (o.ipv4addrs as { ipv4addr?: string; mac?: string }[] | undefined) ?? [];
              const v6 = (o.ipv6addrs as { ipv6addr?: string; duid?: string }[] | undefined) ?? [];
              for (const a of v4) if (a.ipv4addr) {
                const ip = canonicalIp(a.ipv4addr);
                snap.addresses.push({ ip, kind: "host", mac: normalizeMac(a.mac), hostname: fqdn, view: str("view"), ref });
                if (o.configure_for_dns !== false) snap.records.push({ name: fqdn, type: "A", value: ip, view: str("view"), servers: [], ref });
              }
              for (const a of v6) if (a.ipv6addr) {
                const ip = canonicalIp(a.ipv6addr);
                snap.addresses.push({ ip, kind: "host", hostname: fqdn, view: str("view"), ref });
                if (o.configure_for_dns !== false) snap.records.push({ name: fqdn, type: "AAAA", value: ip, view: str("view"), servers: [], ref });
              }
              break;
            }
            case "record:a": case "record:aaaa":
              snap.records.push({ name: lowerName(str("name") ?? ""), type: object === "record:a" ? "A" : "AAAA", value: canonicalIp(str(object === "record:a" ? "ipv4addr" : "ipv6addr") ?? ""), view: str("view"), ttl: o.ttl === undefined ? undefined : String(o.ttl), servers: [], ref });
              break;
            case "record:ptr":
              snap.records.push({ name: lowerName(str("name") ?? ""), type: "PTR", value: lowerName(str("ptrdname") ?? ""), view: str("view"), servers: [], ref });
              break;
            case "record:cname":
              snap.records.push({ name: lowerName(str("name") ?? ""), type: "CNAME", value: lowerName(str("canonical") ?? ""), view: str("view"), servers: [], ref });
              break;
            case "zone_auth": {
              const format = (str("zone_format") ?? "FORWARD").toUpperCase();
              snap.zones.push({ fqdn: lowerName(str("fqdn") ?? ""), kind: format === "FORWARD" ? "authoritative" : "reverse", view: str("view"), ref });
              break;
            }
          }
          ledger.imported(object);
        } catch (e) {
          ledger.skip(object, { severity: "error", code: "INVALID_VALUE", message: `${object}: ${e instanceof Error ? e.message : String(e)}`, ref });
        }
      }
    }
  }
  return { snapshot: snap, stats: ledger.stats, issues: ledger.issues, requests: http.log };
}
