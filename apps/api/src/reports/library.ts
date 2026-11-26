/**
 * Report library (catalogue M13.1). Each report reads through the caller's row-level security, so a report only
 * ever contains companies and modules the person is granted.
 */
import type { Queryable } from "../db.js";
import type { Cell, Report, Section } from "./model.js";
import { listSites } from "../sites.js";

export interface ReportDef { id: string; title: string; description: string; perCompany: boolean }

export const REPORTS: readonly ReportDef[] = [
  { id: "executive", title: "Executive summary", description: "Key figures, findings by check, fullest subnets, open alerts and latest imports.", perCompany: true },
  { id: "sites", title: "Sites and locations", description: "Region, country, state, city and site, with networks, VLANs, DHCP, devices and findings per site; networks and devices by site.", perCompany: true },
  { id: "dhcp", title: "DHCP scopes, options and leases", description: "Ranges with active leases, every DHCP option with its level and site, fixed addresses and reservations.", perCompany: true },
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
      rows: await all(q, `SELECT s.network::text AS network, s.name, s.kind, s.vlan, st.name AS site, s.used_addresses AS used,
          CASE WHEN family(s.network) = 4 AND masklen(s.network) <= 30 THEN (2 ^ (32 - masklen(s.network)) - 2)::bigint END AS usable,
          CASE WHEN family(s.network) = 4 AND masklen(s.network) <= 30 AND s.used_addresses IS NOT NULL THEN round(100.0 * s.used_addresses / (2 ^ (32 - masklen(s.network)) - 2))::int END AS pct,
          (SELECT string_agg(DISTINCT f.code, ', ') FROM synecc.finding f WHERE f.customer_id = s.customer_id AND f.object_id = s.id) AS findings, s.source
        FROM synecc.ipam_subnet s LEFT JOIN synecc.site st ON st.id = s.site_id WHERE s.customer_id = $1 ORDER BY s.network`, p) });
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
    const rows = await all(q, `SELECT d.hostname, host(d.mgmt_ip) AS mgmt_ip, d.role, d.vendor, d.model, d.os || ' ' || coalesce(d.os_version, '') AS os, coalesce(st.name, d.site) AS site, d.status,
        to_char(d.end_of_life, 'YYYY-MM-DD') AS eol, to_char(d.licence_expiry, 'YYYY-MM-DD') AS licence, d.serial, d.source
      FROM synecc.device d LEFT JOIN synecc.site st ON st.id = d.site_id WHERE d.customer_id = $1 ORDER BY 7, d.hostname`, p);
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

  if (id === "sites") {
    const sites = await listSites(q, customerId!) as Row[];
    const g = await q1<{ ipam: boolean; dhcp: boolean; devices: boolean }>(q, "SELECT synecc.can_read($1, 'ipam') AS ipam, synecc.can_read($1, 'dhcp') AS dhcp, synecc.can_read($1, 'devices') AS devices", p);
    const count = (k: string) => sites.reduce((n, s) => n + num(s[k]), 0);
    sections.push({ kind: "figures", title: "Locations", items: [
      { label: "Sites", value: sites.length }, { label: "Regions", value: new Set(sites.map(s => s.region ?? "")).size }, { label: "Countries", value: new Set(sites.map(s => s.country ?? "")).size },
      { label: "Cities", value: new Set(sites.map(s => `${String(s.country)}/${String(s.city)}`)).size },
      { label: "Networks", value: count("networks") }, { label: "Devices", value: count("devices") }, { label: "Active leases", value: count("leases") },
      { label: "Sites with conflicting attributes", value: sites.filter(s => s.conflicts && JSON.stringify(s.conflicts) !== "{}").length, tone: "warn" }] });
    sections.push({ kind: "table", title: "Sites", columns: [{ key: "region", label: "Region" }, { key: "country", label: "Country" }, { key: "state", label: "State" }, { key: "city", label: "City" },
      { key: "name", label: "Site" }, { key: "buildings", label: "Buildings" }, { key: "address", label: "Address" }, { key: "networks", label: "Networks", type: "number" }, { key: "pct", label: "IPv4 in use", type: "percent" },
      { key: "vlans", label: "VLANs", type: "number" }, { key: "ranges", label: "DHCP ranges", type: "number" }, { key: "leases", label: "Active leases", type: "number" },
      { key: "devices", label: "Devices", type: "number" }, { key: "devicesDown", label: "Devices down", type: "number" }, { key: "findings", label: "Findings", type: "number" }, { key: "conflicts", label: "Conflicting attributes" }],
      rows: sites.map(s => ({ ...s, buildings: Array.isArray(s.buildings) ? (s.buildings as unknown as string[]).join(", ") : null,
        pct: num(s.usable) ? Math.round((100 * num(s.used)) / num(s.usable)) : null,
        conflicts: s.conflicts && JSON.stringify(s.conflicts) !== "{}" ? Object.entries(s.conflicts as unknown as Record<string, string[]>).map(([k, v]) => `${k}: ${v.join(" / ")}`).join("; ") : null })),
      note: g?.devices ? undefined : "Device counts are empty: you have no Devices grant for this company." });
    if (g?.ipam) sections.push({ kind: "table", title: "Networks by site", columns: [{ key: "site", label: "Site" }, { key: "building", label: "Building" }, { key: "network", label: "Network" }, { key: "name", label: "Name" },
      { key: "vlan", label: "VLAN" }, { key: "used", label: "In use", type: "number" }, { key: "source", label: "Platform" }],
      rows: await all(q, `SELECT coalesce(st.name, '(no site)') AS site, s.location->>'building' AS building, s.network::text AS network, s.name, s.vlan, s.used_addresses AS used, s.source
        FROM synecc.ipam_subnet s LEFT JOIN synecc.site st ON st.id = s.site_id WHERE s.customer_id = $1 AND s.kind = 'network' ORDER BY st.name NULLS LAST, s.network`, p) });
    if (g?.ipam || g?.devices) sections.push({ kind: "table", title: "VLANs by site", columns: [{ key: "site", label: "Site" }, { key: "vlan", label: "VLAN" }, { key: "name", label: "Name" },
      { key: "subnets", label: "Subnets", type: "number" }, { key: "interfaces", label: "Interfaces", type: "number" }, { key: "devices", label: "Devices", type: "number" }],
      rows: await all(q, `SELECT coalesce(st.name, '(no site)') AS site, v.vlan_id AS vlan, v.name, v.subnets, v.interfaces, v.devices FROM synecc.vlan v LEFT JOIN synecc.site st ON st.id = v.site_id
        WHERE v.customer_id = $1 ORDER BY st.name NULLS LAST, CASE WHEN v.vlan_id ~ '^[0-9]+$' THEN v.vlan_id::int END`, p) });
    if (g?.devices) sections.push({ kind: "table", title: "Devices by site", columns: [{ key: "site", label: "Site" }, { key: "building", label: "Building" }, { key: "hostname", label: "Hostname" },
      { key: "role", label: "Role" }, { key: "model", label: "Model" }, { key: "status", label: "Status" }, { key: "declared", label: "Site on the device" }],
      rows: await all(q, `SELECT coalesce(st.name, '(no site)') AS site, d.location->>'building' AS building, d.hostname, d.role, coalesce(d.vendor || ' ', '') || coalesce(d.model, '') AS model, d.status, d.site AS declared
        FROM synecc.device d LEFT JOIN synecc.site st ON st.id = d.site_id WHERE d.customer_id = $1 ORDER BY st.name NULLS LAST, d.hostname`, p) });
  }

  if (id === "dhcp") {
    const ranges = await all(q, `SELECT coalesce(st.name, '(no site)') AS site, host(r.start_ip) || ' - ' || host(r.end_ip) AS range, r.name, s.network::text AS subnet, (r.end_ip - r.start_ip + 1)::bigint AS size,
        (SELECT count(*) FROM synecc.dhcp_lease l WHERE l.range_id = r.id AND l.state = 'active')::int AS leases, array_to_string(r.servers, ', ') AS servers, r.source
      FROM synecc.ddi_range r LEFT JOIN synecc.site st ON st.id = r.site_id LEFT JOIN synecc.ipam_subnet s ON s.id = r.subnet_id
      WHERE r.customer_id = $1 AND r.kind = 'dhcp' ORDER BY st.name NULLS LAST, r.start_ip`, p);
    const options = await all(q, `SELECT coalesce(st.name, '') AS site, o.level, o.target, o.code, o.name, o.value, o.vendor_class AS vendor_class, o.user_class AS user_class, o.server, o.source
      FROM synecc.dhcp_option o LEFT JOIN synecc.site st ON st.id = o.site_id WHERE o.customer_id = $1
      ORDER BY CASE o.level WHEN 'server' THEN 1 WHEN 'class' THEN 2 ELSE 3 END, st.name NULLS FIRST, o.target, o.code`, p);
    const reserved = await all(q, `SELECT coalesce(st.name, '(no site)') AS site, host(a.ip) AS ip, a.kind, a.mac, a.hostname, s.network::text AS subnet, a.source
      FROM synecc.ipam_address a LEFT JOIN synecc.ipam_subnet s ON s.id = a.subnet_id LEFT JOIN synecc.site st ON st.id = s.site_id
      WHERE a.customer_id = $1 AND a.kind IN ('fixed', 'reservation') ORDER BY st.name NULLS LAST, a.ip`, p);
    const leases = await q1<Row>(q, `SELECT count(*) FILTER (WHERE state = 'active')::int AS active, count(*) FILTER (WHERE state = 'expired')::int AS expired, count(*)::int AS total FROM synecc.dhcp_lease WHERE customer_id = $1`, p);
    sections.push({ kind: "figures", title: "DHCP", items: [{ label: "DHCP ranges", value: ranges.length }, { label: "Options", value: options.length }, { label: "Fixed addresses and reservations", value: reserved.length },
      { label: "Active leases", value: num(leases?.active) }, { label: "Expired leases", value: num(leases?.expired) }] });
    sections.push({ kind: "table", title: "Ranges", columns: [{ key: "site", label: "Site" }, { key: "range", label: "Range" }, { key: "name", label: "Name" }, { key: "subnet", label: "Subnet" },
      { key: "size", label: "Size", type: "number" }, { key: "leases", label: "Active leases", type: "number" }, { key: "servers", label: "Servers" }, { key: "source", label: "Platform" }], rows: ranges });
    sections.push({ kind: "table", title: "Options", columns: [{ key: "site", label: "Site" }, { key: "level", label: "Level" }, { key: "target", label: "Set on" }, { key: "code", label: "Option", type: "number" },
      { key: "name", label: "Name" }, { key: "value", label: "Value" }, { key: "vendor_class", label: "Vendor class" }, { key: "user_class", label: "User class" }, { key: "server", label: "Server" }, { key: "source", label: "Platform" }], rows: options });
    sections.push({ kind: "table", title: "Fixed addresses and reservations", columns: [{ key: "site", label: "Site" }, { key: "ip", label: "Address" }, { key: "kind", label: "Type" }, { key: "mac", label: "MAC" },
      { key: "hostname", label: "Host name" }, { key: "subnet", label: "Subnet" }, { key: "source", label: "Platform" }], rows: reserved,
      note: reserved.length || !ranges.length ? undefined : "Fixed addresses need the IPAM grant." });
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
