/**
 * Report library (catalogue M13.1). Each report reads through the caller's row-level security, so a report only
 * ever contains companies and modules the person is granted.
 */
import type { Queryable } from "../db.js";
import type { Cell, Report, Section } from "./model.js";

export interface ReportDef { id: string; title: string; description: string; perCompany: boolean }

export const REPORTS: readonly ReportDef[] = [
  { id: "executive", title: "Executive summary", description: "Key figures, findings by check, fullest subnets, open alerts and latest imports.", perCompany: true },
  { id: "subnets", title: "Subnet inventory", description: "Every subnet with utilisation, health, findings, site, VLAN and platform.", perCompany: true },
  { id: "findings", title: "Issues and conflicts", description: "Every finding of the hygiene checks with severity, object and detail.", perCompany: true },
  { id: "devices", title: "Devices, lifecycle and licences", description: "Devices with model, OS, end of support, licence expiry and status.", perCompany: true },
  { id: "dns-zones", title: "DNS zones", description: "Zones with type, record count, DNSSEC and platform.", perCompany: true },
  { id: "alerts", title: "Open alerts", description: "Open and acknowledged alerts with severity, rule and comments.", perCompany: true },
  { id: "capacity", title: "Managed data per company", description: "Consolidated counts of managed objects for every company you can see.", perCompany: false }
];

type Row = Record<string, Cell>;
const q1 = async <T>(q: Queryable, sql: string, p: unknown[]) => (await q.query<T>(sql, p)).rows[0];
const all = async (q: Queryable, sql: string, p: unknown[]) => (await q.query<Row>(sql, p)).rows;
const num = (v: unknown) => (v === null || v === undefined ? 0 : Number(v));

export async function buildReport(q: Queryable, id: string, customerId: string | undefined): Promise<Report | undefined> {
  const def = REPORTS.find(r => r.id === id);
  if (!def) return undefined;
  const me = await q1<{ name: string }>(q, "SELECT display_name AS name FROM synecc.person WHERE id = synecc.current_person()", []);
  const base = { id: def.id, title: def.title, subtitle: def.description, generatedAt: new Date().toISOString(), generatedBy: me?.name };
  let customer: string | undefined;
  if (def.perCompany) {
    const c = customerId ? await q1<{ name: string }>(q, "SELECT name FROM synecc.customer WHERE id = $1", [customerId]) : undefined;
    if (!c) return undefined; // not visible to this person
    customer = c.name;
  }
  const sections: Section[] = [];
  const p = [customerId];

  if (id === "executive") {
    const ipam = await q1<Row>(q, `SELECT count(*) FILTER (WHERE kind = 'network')::int AS subnets, count(*) FILTER (WHERE kind = 'network' AND family(network) = 6)::int AS v6,
        coalesce(sum(used_addresses) FILTER (WHERE kind = 'network' AND family(network) = 4), 0)::bigint AS used,
        coalesce(sum(CASE WHEN kind = 'network' AND family(network) = 4 AND masklen(network) <= 30 THEN 2 ^ (32 - masklen(network)) - 2 END), 0)::bigint AS usable
      FROM synecc.ipam_subnet WHERE customer_id = $1`, p);
    const counts = await q1<Row>(q, `SELECT (SELECT count(*) FROM synecc.ipam_address WHERE customer_id = $1)::int AS addresses,
        (SELECT count(*) FROM synecc.ddi_range WHERE customer_id = $1 AND kind = 'dhcp')::int AS ranges,
        (SELECT count(*) FROM synecc.dns_record WHERE customer_id = $1)::int AS records,
        (SELECT count(*) FROM synecc.device WHERE customer_id = $1)::int AS devices,
        (SELECT count(*) FROM synecc.device WHERE customer_id = $1 AND status = 'down')::int AS down,
        (SELECT count(*) FROM synecc.alert WHERE customer_id = $1 AND status = 'open' AND severity = 'critical')::int AS critical,
        (SELECT count(*) FROM synecc.alert WHERE customer_id = $1 AND status <> 'resolved')::int AS alerts`, p);
    const pct = num(ipam?.usable) ? Math.round((100 * num(ipam?.used)) / num(ipam?.usable)) : 0;
    sections.push({ kind: "figures", title: "Key figures", items: [
      { label: "Subnets", value: num(ipam?.subnets) }, { label: "IPv6 subnets", value: num(ipam?.v6) }, { label: "IP addresses", value: num(counts?.addresses) },
      { label: "IPv4 space in use", value: `${pct}%`, tone: pct >= 85 ? "warn" : "good" }, { label: "DHCP ranges", value: num(counts?.ranges) }, { label: "DNS records", value: num(counts?.records) },
      { label: "Devices", value: num(counts?.devices) }, { label: "Devices down", value: num(counts?.down), tone: num(counts?.down) ? "crit" : "good" },
      { label: "Open alerts", value: num(counts?.alerts) }, { label: "Critical alerts", value: num(counts?.critical), tone: num(counts?.critical) ? "crit" : "good" }
    ] });
    sections.push({ kind: "table", title: "Findings by check", columns: [{ key: "code", label: "Check" }, { key: "severity", label: "Severity" }, { key: "module", label: "Module" }, { key: "count", label: "Count", type: "number" }],
      rows: await all(q, `SELECT code, severity, catalog_ref AS module, count(*)::int AS count FROM synecc.finding WHERE customer_id = $1 GROUP BY 1, 2, 3 ORDER BY 4 DESC`, p) });
    sections.push({ kind: "table", title: "Fullest subnets", columns: [{ key: "network", label: "Subnet" }, { key: "name", label: "Name" }, { key: "used", label: "In use", type: "number" }, { key: "usable", label: "Usable", type: "number" }, { key: "pct", label: "Utilisation", type: "percent" }],
      rows: await all(q, `SELECT network::text AS network, name, used_addresses AS used, (2 ^ (32 - masklen(network)) - 2)::bigint AS usable, round(100.0 * used_addresses / (2 ^ (32 - masklen(network)) - 2))::int AS pct
        FROM synecc.ipam_subnet WHERE customer_id = $1 AND kind = 'network' AND family(network) = 4 AND masklen(network) <= 30 AND used_addresses IS NOT NULL
        ORDER BY used_addresses / (2 ^ (32 - masklen(network)) - 2) DESC LIMIT 20`, p) });
    sections.push({ kind: "table", title: "Latest imports", columns: [{ key: "source", label: "Source" }, { key: "platform", label: "Platform" }, { key: "finished", label: "Finished (UTC)" }],
      rows: await all(q, `SELECT DISTINCT ON (source) source, platform, to_char(finished_at, 'YYYY-MM-DD HH24:MI') AS finished FROM synecc.import_run WHERE customer_id = $1 AND status = 'succeeded' ORDER BY source, finished_at DESC`, p) });
  }

  if (id === "subnets") {
    sections.push({ kind: "table", title: "Subnets", columns: [
      { key: "network", label: "Network" }, { key: "name", label: "Name" }, { key: "kind", label: "Kind" }, { key: "vlan", label: "VLAN" }, { key: "site", label: "Site" },
      { key: "used", label: "In use", type: "number" }, { key: "usable", label: "Usable", type: "number" }, { key: "pct", label: "Utilisation", type: "percent" },
      { key: "findings", label: "Findings" }, { key: "source", label: "Platform" }],
      rows: await all(q, `SELECT s.network::text AS network, s.name, s.kind, s.vlan, s.attributes ->> 'Site' AS site, s.used_addresses AS used,
          CASE WHEN family(s.network) = 4 AND masklen(s.network) <= 30 THEN (2 ^ (32 - masklen(s.network)) - 2)::bigint END AS usable,
          CASE WHEN family(s.network) = 4 AND masklen(s.network) <= 30 AND s.used_addresses IS NOT NULL THEN round(100.0 * s.used_addresses / (2 ^ (32 - masklen(s.network)) - 2))::int END AS pct,
          (SELECT string_agg(DISTINCT f.code, ', ') FROM synecc.finding f WHERE f.customer_id = s.customer_id AND f.object_id = s.id) AS findings, s.source
        FROM synecc.ipam_subnet s WHERE s.customer_id = $1 ORDER BY s.network`, p) });
  }

  if (id === "findings") {
    const rows = await all(q, `SELECT severity, code, catalog_ref AS module, object_type AS type, subject, detail, array_to_string(sources, ', ') AS platforms
      FROM synecc.finding WHERE customer_id = $1 ORDER BY CASE severity WHEN 'critical' THEN 1 WHEN 'warning' THEN 2 ELSE 3 END, code, subject`, p);
    const by = (s: string) => rows.filter(r => r.severity === s).length;
    sections.push({ kind: "figures", title: "Summary", items: [{ label: "Critical", value: by("critical"), tone: by("critical") ? "crit" : "good" }, { label: "Warnings", value: by("warning"), tone: by("warning") ? "warn" : "good" }, { label: "Information", value: by("info") }] });
    sections.push({ kind: "table", title: "Findings", columns: [{ key: "severity", label: "Severity" }, { key: "code", label: "Check" }, { key: "module", label: "Module" }, { key: "type", label: "Object type" },
      { key: "subject", label: "Object" }, { key: "detail", label: "Detail" }, { key: "platforms", label: "Platforms" }], rows });
  }

  if (id === "devices") {
    const rows = await all(q, `SELECT hostname, host(mgmt_ip) AS mgmt_ip, role, vendor, model, os || ' ' || coalesce(os_version, '') AS os, site, status,
        to_char(end_of_life, 'YYYY-MM-DD') AS eol, to_char(licence_expiry, 'YYYY-MM-DD') AS licence, serial, source
      FROM synecc.device WHERE customer_id = $1 ORDER BY site, hostname`, p);
    const today = new Date().toISOString().slice(0, 10);
    const soon = new Date(Date.now() + 60 * 86400000).toISOString().slice(0, 10);
    sections.push({ kind: "figures", title: "Lifecycle", items: [
      { label: "Devices", value: rows.length }, { label: "Down", value: rows.filter(r => r.status === "down").length, tone: "crit" },
      { label: "Past end of support", value: rows.filter(r => r.eol && String(r.eol) < today).length, tone: "warn" },
      { label: "Licence expired", value: rows.filter(r => r.licence && String(r.licence) < today).length, tone: "crit" },
      { label: "Licence expiring in 60 days", value: rows.filter(r => r.licence && String(r.licence) >= today && String(r.licence) < soon).length, tone: "warn" }] });
    sections.push({ kind: "table", title: "Devices", columns: [{ key: "hostname", label: "Hostname" }, { key: "mgmt_ip", label: "Management IP" }, { key: "role", label: "Role" }, { key: "vendor", label: "Vendor" },
      { key: "model", label: "Model" }, { key: "os", label: "OS" }, { key: "site", label: "Site" }, { key: "status", label: "Status" }, { key: "eol", label: "End of support", type: "date" },
      { key: "licence", label: "Licence expiry", type: "date" }, { key: "serial", label: "Serial" }, { key: "source", label: "Source" }], rows });
  }

  if (id === "dns-zones") {
    sections.push({ kind: "table", title: "Zones", columns: [{ key: "zone", label: "Zone" }, { key: "kind", label: "Type" }, { key: "records", label: "Records", type: "number" }, { key: "signed", label: "DNSSEC" }, { key: "view", label: "View" }, { key: "source", label: "Platform" }],
      rows: await all(q, `SELECT z.fqdn AS zone, z.kind, (SELECT count(*) FROM synecc.dns_record d WHERE d.customer_id = z.customer_id AND d.zone = z.fqdn)::int AS records,
          CASE WHEN z.signed THEN 'Signed' WHEN z.signed IS FALSE THEN 'Unsigned' ELSE 'Unknown' END AS signed, z.view, z.source
        FROM synecc.dns_zone z WHERE z.customer_id = $1 ORDER BY z.fqdn`, p) });
  }

  if (id === "alerts") {
    sections.push({ kind: "table", title: "Alerts", columns: [{ key: "severity", label: "Severity" }, { key: "status", label: "Status" }, { key: "title", label: "Alert" }, { key: "detail", label: "Detail" },
      { key: "rule", label: "Rule" }, { key: "first", label: "First seen (UTC)" }, { key: "owner", label: "Acknowledged by" }, { key: "comment", label: "Comment" }],
      rows: await all(q, `SELECT a.severity, a.status, a.title, a.detail, r.name AS rule, to_char(a.first_seen, 'YYYY-MM-DD HH24:MI') AS first, p.display_name AS owner, a.comment
        FROM synecc.alert a LEFT JOIN synecc.alert_rule r ON r.id = a.rule_id LEFT JOIN synecc.person p ON p.id = a.acknowledged_by
        WHERE a.customer_id = $1 AND a.status <> 'resolved' ORDER BY CASE a.severity WHEN 'critical' THEN 1 WHEN 'warning' THEN 2 ELSE 3 END, a.first_seen`, p) });
  }

  if (id === "capacity") {
    const rows = (await q.query<{ name: string; code: string | null; metrics: Record<string, number | string> }>("SELECT name, code, metrics FROM synecc.capacity_report()")).rows;
    const keys: [string, string][] = [["subnets_v4", "IPv4 subnets"], ["subnets_v6", "IPv6 subnets"], ["containers", "Containers"], ["addresses", "IP addresses"], ["dhcp_ranges", "DHCP ranges"],
      ["dns_records", "DNS records"], ["zones", "Zones"], ["sources", "Sources"], ["grants_active", "Active grants"]];
    sections.push({ kind: "table", title: "Managed data per company", columns: [{ key: "name", label: "Company" }, { key: "code", label: "Code" }, ...keys.map(([k, l]) => ({ key: k, label: l, type: "number" as const }))],
      rows: rows.map(r => ({ name: r.name, code: r.code, ...Object.fromEntries(keys.map(([k]) => [k, typeof r.metrics[k] === "number" ? r.metrics[k] : null])) })),
      note: "Empty cells mean you have no grant for that module in that company." });
  }

  return { ...base, customer, sections, primaryTable: id === "executive" ? 0 : 0 };
}
