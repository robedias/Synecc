/**
 * Infoblox Universal DDI (Cloud Services Portal) connector (catalogue M04.7, read-only).
 * REST API at https://csp.infoblox.com/api/ddi/v1/... with header "Authorization: Token <API key>".
 * Use a service-user API key with a read-only role. Paged with _limit/_offset; nothing is written.
 * DHCP options come from the dhcp_options of subnets and ranges, named through dhcp/option_code. Leases are not
 * read yet: the lease endpoint must first be confirmed against a real tenant (research thread, Staging).
 */
import { canonicalIp, canonicalPrefix, lowerName, normalizeMac } from "../net.js";
import { emptySnapshot, Ledger, type ImportResult, type SourceRef } from "../model.js";
import { ReadOnlyHttp, type HttpOptions } from "./http.js";

export interface UddiConfig {
  /** Defaults to https://csp.infoblox.com (EU tenants: https://csp.eu.infoblox.com). */
  host?: string;
  apiKey: string;
  pageSize?: number;
  http?: Partial<HttpOptions>;
  /**
   * Incremental run (research brief P1.6): only objects changed since this time (minus 5 minutes of overlap) are read
   * and nothing is removed. Without it the run is full; the scheduler forces a full reconcile at least weekly.
   */
  since?: string;
}

interface Results<T> { results?: T[] }
type Obj = Record<string, unknown>;

export function uddiHttp(cfg: UddiConfig): ReadOnlyHttp {
  return new ReadOnlyHttp({ ...cfg.http, baseUrl: cfg.host ?? "https://csp.infoblox.com", headers: { ...cfg.http?.headers, authorization: `Token ${cfg.apiKey}` } });
}

export async function* uddiPages(http: ReadOnlyHttp, path: string, pageSize: number, fields?: string, filter?: string): AsyncGenerator<Obj[]> {
  for (let offset = 0; ; offset += pageSize) {
    const page = await http.getJson<Results<Obj>>(path, { _limit: pageSize, _offset: offset, _fields: fields, ...(filter ? { _filter: filter } : {}) });
    const rows = page.results ?? [];
    yield rows;
    if (rows.length < pageSize) return;
  }
}

export async function testUddi(cfg: UddiConfig): Promise<string> {
  const http = uddiHttp(cfg);
  const r = await http.getJson<Results<Obj>>("api/ddi/v1/ipam/ip_space", { _limit: 1 });
  return `Connected to Universal DDI (${(r.results ?? []).length ? "IP spaces readable" : "no IP space visible to this key"})`;
}

export async function fetchUddi(cfg: UddiConfig): Promise<ImportResult & { requests: string[] }> {
  const http = uddiHttp(cfg);
  const size = cfg.pageSize ?? 1000;
  const snap = emptySnapshot("infoblox-uddi");
  const ledger = new Ledger();
  const spaces = new Map<string, string>();
  const views = new Map<string, string>();
  for await (const rows of uddiPages(http, "api/ddi/v1/ipam/ip_space", size, "id,name")) for (const s of rows) spaces.set(String(s.id), String(s.name ?? s.id));
  for await (const rows of uddiPages(http, "api/ddi/v1/dns/view", size, "id,name")) for (const v of rows) views.set(String(v.id), String(v.name ?? v.id));
  const codes = new Map<string, { code: number; name?: string }>();
  for await (const rows of uddiPages(http, "api/ddi/v1/dhcp/option_code", size, "id,code,name")) for (const c of rows) if (typeof c.code === "number") codes.set(String(c.id), { code: c.code, name: typeof c.name === "string" ? c.name : undefined });
  snap.options = [];
  const dhcpOptions = (o: Obj, level: "network" | "range", at: { network?: string; ip?: string; target: string }, ref: SourceRef) => {
    for (const x of (Array.isArray(o.dhcp_options) ? o.dhcp_options : []) as Obj[]) {
      const c = codes.get(String(x.option_code));
      if (!c || x.option_value === undefined) continue;
      snap.options!.push({ level, ...at, code: c.code, name: c.name, value: String(x.option_value), ref });
    }
  };
  const str = (o: Obj, k: string) => (typeof o[k] === "string" ? (o[k] as string) : undefined);
  const tags = (o: Obj): Record<string, string> => Object.fromEntries(Object.entries((o.tags as Obj | undefined) ?? {}).map(([k, v]) => [k, String(v)]));
  const meta = (o: Obj) => ({ sourceKey: str(o, "id"), disabled: o.disabled === true ? true : undefined, sourceCreatedAt: str(o, "created_at"), sourceUpdatedAt: str(o, "updated_at") });
  const started = new Date().toISOString();
  let watermark = cfg.since ?? "";
  const filter = cfg.since ? `updated_at>"${new Date(Date.parse(cfg.since) - 5 * 60000).toISOString()}"` : undefined;
  const M = "id,created_at,updated_at";

  const sections: [string, string, string, (o: Obj, ref: SourceRef) => void][] = [
    ["address_block", "api/ddi/v1/ipam/address_block", `address,cidr,name,comment,space,tags,${M}`, (o, ref) => {
      snap.subnets.push({ ...meta(o), network: canonicalPrefix(`${str(o, "address")}/${o.cidr}`).cidr, kind: "container", name: str(o, "name"), comment: str(o, "comment"), view: spaces.get(String(o.space)), attributes: tags(o), ref });
    }],
    ["subnet", "api/ddi/v1/ipam/subnet", `address,cidr,name,comment,space,tags,dhcp_options,${M}`, (o, ref) => {
      const t = tags(o);
      const network = canonicalPrefix(`${str(o, "address")}/${o.cidr}`).cidr;
      snap.subnets.push({ ...meta(o), network, kind: "network", name: str(o, "name"), comment: str(o, "comment"), view: spaces.get(String(o.space)), vlan: t["VLAN"], attributes: t, ref });
      dhcpOptions(o, "network", { network, target: network }, ref);
    }],
    ["range", "api/ddi/v1/ipam/range", `start,end,name,comment,space,dhcp_options,tags,${M}`, (o, ref) => {
      const start = canonicalIp(str(o, "start") ?? ""), end = canonicalIp(str(o, "end") ?? "");
      snap.ranges.push({ ...meta(o), start, end, kind: "dhcp", name: str(o, "name") ?? str(o, "comment"), view: spaces.get(String(o.space)), servers: [], attributes: tags(o), ref });
      dhcpOptions(o, "range", { ip: start, target: `${start} - ${end}` }, ref);
    }],
    ["address", "api/ddi/v1/ipam/address", `address,hwaddr,names,usage,comment,space,tags,${M}`, (o, ref) => {
      const usage = Array.isArray(o.usage) ? (o.usage as string[]) : [];
      const names = Array.isArray(o.names) ? (o.names as { name?: string }[]).map(n => n.name).filter(Boolean) as string[] : [];
      snap.addresses.push({ ...meta(o), attributes: tags(o), ip: canonicalIp(str(o, "address") ?? ""), kind: usage.includes("DHCP RESERVED") || usage.includes("DHCP FIXED") ? "reservation" : "ipam",
        mac: normalizeMac(str(o, "hwaddr")), hostname: names[0] ? lowerName(names[0]) : undefined, view: spaces.get(String(o.space)), state: usage.join(", ") || undefined, comment: str(o, "comment"), ref });
    }],
    ["fixed_address", "api/ddi/v1/dhcp/fixed_address", `address,match_type,match_value,name,comment,ip_space,tags,${M}`, (o, ref) => {
      const mac = String(o.match_type ?? "mac") === "mac" ? normalizeMac(str(o, "match_value")) : undefined;
      snap.addresses.push({ ...meta(o), attributes: tags(o), ip: canonicalIp(str(o, "address") ?? ""), kind: "fixed", mac, hostname: str(o, "name") ? lowerName(str(o, "name")!) : undefined,
        view: spaces.get(String(o.ip_space)), comment: str(o, "comment"), ref });
    }],
    ["auth_zone", "api/ddi/v1/dns/auth_zone", `fqdn,view,primary_type,tags,disabled,${M}`, (o, ref) => {
      const fqdn = lowerName(str(o, "fqdn") ?? "");
      snap.zones.push({ ...meta(o), attributes: tags(o), fqdn, kind: fqdn.endsWith(".arpa") ? "reverse" : "authoritative", view: views.get(String(o.view)), ref });
    }],
    ["forward_zone", "api/ddi/v1/dns/forward_zone", `fqdn,view,external_forwarders,tags,disabled,${M}`, (o, ref) => {
      const fw = Array.isArray(o.external_forwarders) ? (o.external_forwarders as { fqdn?: string; address?: string }[]).map(x => x.fqdn ?? x.address ?? "").filter(Boolean) : [];
      snap.zones.push({ ...meta(o), attributes: tags(o), fqdn: lowerName(str(o, "fqdn") ?? ""), kind: "forward", view: views.get(String(o.view)), primaryServers: fw, ref });
    }],
    ["record", "api/ddi/v1/dns/record", `absolute_name_spec,type,rdata,zone,view,ttl,disabled,${M}`, (o, ref) => {
      const type = String(o.type ?? "").toUpperCase();
      const rdata = (o.rdata as Obj | undefined) ?? {};
      let value = "";
      if (type === "A" || type === "AAAA") value = canonicalIp(String(rdata.address ?? ""));
      else if (type === "PTR") value = lowerName(String(rdata.dname ?? ""));
      else if (type === "CNAME") value = lowerName(String(rdata.cname ?? ""));
      else value = Object.values(rdata).map(String).join(" ");
      snap.records.push({ ...meta(o), name: lowerName(str(o, "absolute_name_spec") ?? ""), type, value, view: views.get(String(o.view)), ttl: o.ttl === undefined ? undefined : String(o.ttl), servers: [], ref });
    }]
  ];

  for (const [type, path, fields, map] of sections) {
    let n = 0;
    for await (const rows of uddiPages(http, path, size, fields, filter)) {
      for (const o of rows) {
        n++;
        ledger.read(type);
        const ref: SourceRef = { file: `uddi:${type}`, line: n };
        const updated = str(o, "updated_at");
        if (updated && updated > watermark) watermark = updated;
        try { map(o, ref); ledger.imported(type); }
        catch (e) { ledger.skip(type, { severity: "error", code: "INVALID_VALUE", message: `${type}: ${e instanceof Error ? e.message : String(e)}`, ref, raw: o }); }
      }
    }
  }
  return { snapshot: snap, stats: ledger.stats, issues: ledger.issues, requests: http.log, mode: cfg.since ? "incremental" : "full", watermark: watermark || started, apiVersion: "ddi/v1" };
}
