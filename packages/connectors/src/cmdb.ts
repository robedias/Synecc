/**
 * CMDB connector (catalogue M04.6, read-only).
 *  - CSV export: one row per configuration item, comma or tab separated, header names matched loosely
 *    (ServiceNow export names such as sys_id, ip_address, sys_class_name, location work as they are).
 *  - ServiceNow Table API: GET /api/now/table/cmdb_ci with a read-only user (role snc_read_only or itil), paged with
 *    sysparm_limit / sysparm_offset, only CIs that have an IP address. Nothing is ever written to the CMDB.
 */
import { parseDelimited, withHeader } from "./csv.js";
import { canonicalIp, lowerName, normalizeMac } from "./net.js";
import { emptySnapshot, Ledger, type CmdbItem, type ImportResult, type SourceRef } from "./model.js";
import { ReadOnlyHttp, type HttpOptions } from "./api/http.js";

const ALIASES: Record<keyof Omit<CmdbItem, "ref" | "attributes" | "sourceKey" | "disabled" | "sourceCreatedAt" | "sourceUpdatedAt">, string[]> = {
  ciKey: ["sys_id", "id", "ci_id", "ciid", "asset_tag"],
  name: ["name", "ci_name", "hostname", "host_name"],
  ciClass: ["sys_class_name", "class", "ci_class", "type"],
  ip: ["ip_address", "ip", "ipaddress", "address"],
  mac: ["mac_address", "mac", "macaddress"],
  fqdn: ["fqdn", "dns_name", "dns_domain_name"],
  site: ["location", "location.name", "site"],
  owner: ["owned_by", "owned_by.name", "owner", "support_group", "assigned_to"],
  environment: ["environment", "used_for"],
  os: ["os", "operating_system", "os_version"],
  status: ["operational_status", "install_status", "status"]
};
const norm = (h: string) => h.trim().toLowerCase().replace(/[\s-]+/g, "_");

/** Reads a CMDB CSV export (comma or tab separated). Rows without a name are skipped with an issue; rows without an IP are kept. */
export function importCmdbCsv(text: string, file = "cmdb.csv"): ImportResult {
  const snap = emptySnapshot("cmdb");
  snap.cmdbItems = [];
  const ledger = new Ledger();
  const firstLine = text.split(/\r?\n/, 1)[0] ?? "";
  const delimiter = (firstLine.match(/\t/g)?.length ?? 0) > (firstLine.match(/,/g)?.length ?? 0) ? "\t" : ",";
  const { header, rows } = withHeader(parseDelimited(text, delimiter));
  const index = new Map(header.map((h, i) => [norm(h), i]));
  const col = (k: keyof typeof ALIASES) => ALIASES[k].map(a => index.get(a)).find(i => i !== undefined);
  const cols = Object.fromEntries((Object.keys(ALIASES) as (keyof typeof ALIASES)[]).map(k => [k, col(k)])) as Record<keyof typeof ALIASES, number | undefined>;
  const known = new Set(Object.values(cols).filter((i): i is number => i !== undefined));
  for (const r of rows) {
    const ref: SourceRef = { file, line: r.line };
    ledger.read("ci");
    const get = (k: keyof typeof ALIASES) => (cols[k] === undefined ? "" : (r.cells[cols[k]!] ?? "").trim());
    try {
      const name = get("name");
      if (!name) { ledger.skip("ci", { severity: "warning", code: "MISSING_NAME", message: `${file}:${r.line}: configuration item without a name`, ref }); continue; }
      const ip = get("ip") ? canonicalIp(get("ip")) : undefined;
      const attributes: Record<string, string> = {};
      header.forEach((h, i) => { if (!known.has(i) && r.cells[i]?.trim()) attributes[h.trim()] = r.cells[i]!.trim(); });
      snap.cmdbItems.push({ ciKey: get("ciKey") || `${name}|${ip ?? ""}`, name, ciClass: get("ciClass") || undefined, ip, mac: normalizeMac(get("mac")),
        fqdn: get("fqdn") ? lowerName(get("fqdn")) : undefined, site: get("site") || undefined, owner: get("owner") || undefined, environment: get("environment") || undefined,
        os: get("os") || undefined, status: get("status") || undefined, attributes, ref });
      ledger.imported("ci");
    } catch (e) {
      ledger.skip("ci", { severity: "error", code: "INVALID_VALUE", message: `${file}:${r.line}: ${e instanceof Error ? e.message : String(e)}`, ref, raw: Object.fromEntries(header.map((h, i) => [h, r.cells[i] ?? ""])) });
    }
  }
  return { snapshot: snap, stats: ledger.stats, issues: ledger.issues, mode: "full" };
}

export interface ServiceNowConfig { instance: string; username: string; password: string; table?: string; pageSize?: number; http?: Partial<HttpOptions> }

const SN_FIELDS = "sys_id,name,ip_address,mac_address,fqdn,sys_class_name,location,owned_by,environment,os,operational_status,install_status,sys_created_on,sys_updated_on";

export function serviceNowHttp(cfg: ServiceNowConfig): ReadOnlyHttp {
  const token = Buffer.from(`${cfg.username}:${cfg.password}`, "utf8").toString("base64");
  return new ReadOnlyHttp({ ...cfg.http, baseUrl: cfg.instance, headers: { ...cfg.http?.headers, authorization: `Basic ${token}`, accept: "application/json" } });
}

export async function testServiceNow(cfg: ServiceNowConfig): Promise<string> {
  const r = await serviceNowHttp(cfg).getJson<{ result: unknown[] }>(`api/now/table/${cfg.table ?? "cmdb_ci"}`, { sysparm_limit: 1, sysparm_fields: "sys_id" });
  return `Connected to ServiceNow (${r.result.length ? "configuration items readable" : "no configuration item visible to this user"})`;
}

/** ServiceNow date time "2026-11-25 10:00:00" (UTC by default for API users) to ISO. */
const snTime = (v: unknown) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(v) ? `${v.replace(" ", "T")}Z` : undefined);

export async function fetchServiceNow(cfg: ServiceNowConfig): Promise<ImportResult & { requests: string[] }> {
  const http = serviceNowHttp(cfg);
  const size = cfg.pageSize ?? 1000;
  const snap = emptySnapshot("cmdb");
  snap.cmdbItems = [];
  const ledger = new Ledger();
  let n = 0;
  for (let offset = 0; ; offset += size) {
    const page = await http.getJson<{ result: Record<string, unknown>[] }>(`api/now/table/${cfg.table ?? "cmdb_ci"}`, {
      sysparm_query: "ip_addressISNOTEMPTY^ORDERBYsys_id", sysparm_fields: SN_FIELDS, sysparm_display_value: "true", sysparm_exclude_reference_link: "true",
      sysparm_limit: size, sysparm_offset: offset });
    const rows = page.result ?? [];
    for (const o of rows) {
      n++;
      const ref: SourceRef = { file: "servicenow:cmdb_ci", line: n };
      ledger.read("cmdb_ci");
      const s = (k: string) => (typeof o[k] === "string" && (o[k] as string).trim() ? (o[k] as string).trim() : undefined);
      try {
        const name = s("name");
        if (!name || !s("sys_id")) { ledger.skip("cmdb_ci", { severity: "warning", code: "MISSING_NAME", message: "configuration item without a name or sys_id", ref }); continue; }
        snap.cmdbItems.push({ ciKey: s("sys_id")!, sourceKey: s("sys_id"), name, ciClass: s("sys_class_name"), ip: s("ip_address") ? canonicalIp(s("ip_address")!) : undefined,
          mac: normalizeMac(s("mac_address")), fqdn: s("fqdn") ? lowerName(s("fqdn")!) : undefined, site: s("location"), owner: s("owned_by"), environment: s("environment"),
          os: s("os"), status: s("operational_status") ?? s("install_status"), sourceCreatedAt: snTime(o.sys_created_on), sourceUpdatedAt: snTime(o.sys_updated_on), ref });
        ledger.imported("cmdb_ci");
      } catch (e) {
        ledger.skip("cmdb_ci", { severity: "error", code: "INVALID_VALUE", message: `cmdb_ci: ${e instanceof Error ? e.message : String(e)}`, ref, raw: o });
      }
    }
    if (rows.length < size) break;
  }
  return { snapshot: snap, stats: ledger.stats, issues: ledger.issues, requests: http.log, mode: "full", apiVersion: "now/table" };
}
