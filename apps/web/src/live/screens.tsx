/**
 * Live MVP screens on the API: issues and conflicts (M05.4, M06.4, M07), DHCP scopes and ranges (M06.1),
 * DNS records (M07.2) and the executive dashboard (M12.1). All read-only (v1).
 */
import { useEffect, useMemo, useState } from "react";
import { CrudPage } from "../crud/CrudPage";
import type { EntityDef, Row } from "../engine/types";
import type { ApiClient } from "./api";

export const FINDING_LABELS: Record<string, string> = {
  IP_CONFLICT: "IP conflict (different MACs)",
  DUPLICATE_SUBNET_ACROSS_SOURCES: "Subnet defined in several platforms",
  NESTED_NETWORK: "Network inside another network",
  DUPLICATE_MAC: "MAC on several addresses",
  SUBNET_FULL: "Subnet 90% full or more",
  SUBNET_UNUSED: "Unused subnet (reclaim)",
  DHCP_RANGE_OUTSIDE_SUBNET: "DHCP range crosses subnet boundary",
  DHCP_RANGE_OVERLAP: "Overlapping DHCP ranges",
  FIXED_IN_DHCP_POOL: "Fixed address inside DHCP pool",
  A_WITHOUT_PTR: "A/AAAA without PTR",
  OUTSIDE_SUBNETS: "DNS record outside every subnet",
  CNAME_DANGLING: "CNAME to a missing name",
  ZONE_EMPTY: "Empty zone",
  ZONE_UNSIGNED_PUBLIC: "Public zone without DNSSEC",
  IPV6_NO_DNS: "IPv6 subnet without AAAA records"
};
const SEVERITY = (s: string) => (s === "critical" ? "Critical" : s === "warning" ? "Warning" : "Info");
const pct = (used: number | null | undefined, usable: number | null | undefined) => (used == null || !usable ? undefined : Math.min(100, Math.round((100 * used) / usable)));
const fmt = (n: number | null | undefined) => (n ?? 0).toLocaleString("en-GB");

function useLoad<T>(api: ApiClient, path: string | undefined): { data?: T; error?: string; loading: boolean } {
  const [state, setState] = useState<{ data?: T; error?: string; loading: boolean }>({ loading: true });
  useEffect(() => {
    if (!path) { setState({ loading: false }); return; }
    let cancelled = false;
    setState(s => ({ ...s, loading: true }));
    api.get<T>(path).then(data => { if (!cancelled) setState({ data, loading: false }); },
      (e: unknown) => { if (!cancelled) setState({ error: e instanceof Error ? e.message : "Could not load", loading: false }); });
    return () => { cancelled = true; };
  }, [api, path]);
  return state;
}

interface Common { api: ApiClient; customerId: string | undefined; onRecordTitle(t: string | undefined): void; onDirtyChange(d: boolean): void }

/* ---------- Issues and conflicts ---------- */
interface Finding { id: string; code: string; severity: string; catalogRef: string; objectType: string; subject: string; detail: string; sources: string[] }
interface FindingsResponse { summary: { code: string; severity: string; catalogRef: string; count: number }[]; items: Finding[]; truncated: boolean }

const findingEntity: EntityDef = {
  id: "findings", singular: "finding", plural: "findings", readOnly: true,
  readOnlyReason: "Found by SyNECC's checks on the imported data after every import. Fix it on the platform; v1 never writes back.",
  fields: [
    { key: "health", label: "Severity", type: "select", options: ["Critical", "Warning", "Info"], filter: "select" },
    { key: "check", label: "Check", type: "select", options: Object.values(FINDING_LABELS), filter: "select" },
    { key: "subject", label: "Object", type: "text", mono: true, filter: "text" },
    { key: "detail", label: "Detail", type: "text", filter: "text" },
    { key: "objectType", label: "Type", type: "select", options: ["subnet", "address", "range", "record", "zone"], filter: "select" },
    { key: "sources", label: "Platforms", type: "text", filter: "text" },
    { key: "module", label: "Module", type: "text", filter: "text" }
  ],
  titleOf: r => `${String(r.check ?? "")}: ${String(r.subject ?? "")}`,
  blank: () => ({})
};

export function Issues({ api, customerId, scope, title, description, onRecordTitle, onDirtyChange }: Common & { scope?: string; title: string; description: string }) {
  const { data, error, loading } = useLoad<FindingsResponse>(api, customerId ? `/customers/${customerId}/findings${scope ? `?prefix=${scope}` : ""}` : undefined);
  const rows = useMemo<Row[]>(() => (data?.items ?? []).map(f => ({
    id: f.id, health: SEVERITY(f.severity), check: FINDING_LABELS[f.code] ?? f.code, subject: f.subject, detail: f.detail,
    objectType: f.objectType, sources: f.sources.join(", "), module: f.catalogRef
  })), [data]);
  const summary = (data?.summary ?? []).filter(s => !scope || s.catalogRef.startsWith(scope));
  return (
    <>
      {error && <p className="notice error-note">{error}</p>}
      {summary.length > 0 && (
        <div className="kpis">
          {summary.map(s => (
            <div key={s.code} className={`kpi sev-${s.severity}`} title={s.catalogRef}>
              <span>{fmt(s.count)}</span>{FINDING_LABELS[s.code] ?? s.code}
            </div>
          ))}
        </div>
      )}
      <CrudPage entity={findingEntity} rows={rows} setRows={() => undefined} roleCanEdit={false} title={title}
        description={description + (data?.truncated ? " Showing the first 20,000 findings." : "")} loading={loading}
        onRecordTitle={onRecordTitle} onDirtyChange={onDirtyChange} />
    </>
  );
}

/* ---------- DHCP scopes and ranges ---------- */
interface ApiRange { id: string; kind: string; start: string; end: string; name: string | null; scope: string | null; servers: string[]; source: string; size: number; used: number; findings: number }
const rangeEntity: EntityDef = {
  id: "ranges", singular: "range", plural: "ranges", readOnly: true, readOnlyReason: "Imported from the customer's DHCP servers. SyNECC v1 never writes back.",
  fields: [
    { key: "range", label: "Range", type: "text", mono: true, filter: "text" },
    { key: "name", label: "Name", type: "text", filter: "text" },
    { key: "kind", label: "Kind", type: "select", options: ["Dhcp", "Exclusion", "Reserved", "Ipam"], filter: "select" },
    { key: "size", label: "Size", type: "number", filter: "range" },
    { key: "used", label: "In use", type: "number", filter: "range" },
    { key: "utilisation", label: "Utilisation", type: "number", unit: "%", filter: "range" },
    { key: "findings", label: "Findings", type: "number", filter: "range" },
    { key: "servers", label: "Servers", type: "text", filter: "text" },
    { key: "source", label: "Source", type: "text", filter: "text" }
  ],
  titleOf: r => `${String(r.range ?? "")} ${String(r.name ?? "")}`.trim(),
  blank: () => ({})
};

export function Ranges({ api, customerId, onRecordTitle, onDirtyChange }: Common) {
  const { data, error, loading } = useLoad<{ items: ApiRange[] }>(api, customerId ? `/customers/${customerId}/ranges` : undefined);
  const rows = useMemo<Row[]>(() => (data?.items ?? []).map(r => ({
    id: r.id, range: `${r.start} - ${r.end}`, name: r.name ?? undefined, kind: r.kind.charAt(0).toUpperCase() + r.kind.slice(1),
    size: Number(r.size), used: r.used, utilisation: pct(r.used, Number(r.size)), findings: r.findings, servers: r.servers.join(", "), source: r.source
  })), [data]);
  return (
    <>
      {error && <p className="notice error-note">{error}</p>}
      <CrudPage entity={rangeEntity} rows={rows} setRows={() => undefined} roleCanEdit={false} title="Scopes and ranges" loading={loading}
        description="DHCP pools, exclusions and reserved ranges from every platform, with the addresses in use inside each range."
        onRecordTitle={onRecordTitle} onDirtyChange={onDirtyChange} />
    </>
  );
}

/* ---------- DNS records ---------- */
interface ApiRecord { id: string; name: string; type: string; value: string; zone: string | null; ttl: string | null; source: string; servers: string[]; findings: number }
const recordEntity: EntityDef = {
  id: "records", singular: "DNS record", plural: "DNS records", readOnly: true, readOnlyReason: "Imported from the customer's DNS servers. SyNECC v1 never writes back.",
  fields: [
    { key: "name", label: "Name", type: "text", mono: true, filter: "text" },
    { key: "type", label: "Type", type: "select", options: ["A", "AAAA", "PTR", "CNAME", "MX", "TXT", "SRV", "NS", "CAA"], filter: "select" },
    { key: "value", label: "Value", type: "text", mono: true, filter: "text" },
    { key: "zone", label: "Zone", type: "text", filter: "text" },
    { key: "ttl", label: "TTL", type: "text", filter: "text" },
    { key: "findings", label: "Findings", type: "number", filter: "range" },
    { key: "source", label: "Source", type: "text", filter: "text" }
  ],
  titleOf: r => `${String(r.name ?? "")} ${String(r.type ?? "")}`,
  blank: () => ({})
};

export function Records({ api, customerId, onRecordTitle, onDirtyChange }: Common) {
  const [q, setQ] = useState("");
  const [type, setType] = useState("");
  const [applied, setApplied] = useState({ q: "", type: "" });
  useEffect(() => { const t = setTimeout(() => setApplied({ q, type }), 400); return () => clearTimeout(t); }, [q, type]);
  const params = new URLSearchParams({ limit: "5000", ...(applied.q ? { q: applied.q } : {}), ...(applied.type ? { type: applied.type } : {}) });
  const { data, error, loading } = useLoad<{ items: ApiRecord[]; total: number }>(api, customerId ? `/customers/${customerId}/records?${params.toString()}` : undefined);
  const rows = useMemo<Row[]>(() => (data?.items ?? []).map(r => ({ id: r.id, name: r.name, type: r.type, value: r.value, zone: r.zone ?? undefined, ttl: r.ttl ?? undefined, findings: r.findings, source: r.source })), [data]);
  return (
    <>
      {error && <p className="notice error-note">{error}</p>}
      <div className="server-search">
        <label>Search all records <input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="Name or value, for example srv- or 10.20." /></label>
        <label>Type <select value={type} onChange={e => setType(e.target.value)}><option value="">Any</option>{recordEntity.fields[1]!.options!.map(o => <option key={o}>{o}</option>)}</select></label>
        {data && <span className="muted small">{fmt(data.total)} match{data.total === 1 ? "" : "es"}{data.total > rows.length ? `, showing the first ${fmt(rows.length)}` : ""}</span>}
      </div>
      <CrudPage entity={recordEntity} rows={rows} setRows={() => undefined} roleCanEdit={false} title="DNS records" loading={loading}
        description="Every DNS record from every platform. The search box above queries the server; the grid filters what is loaded."
        onRecordTitle={onRecordTitle} onDirtyChange={onDirtyChange} />
    </>
  );
}

/* ---------- Executive dashboard ---------- */
interface Dashboard {
  access: { ipam: boolean; dns: boolean; dhcp: boolean };
  ipam: { subnets: number; containers: number; v6: number; used: number; usable: number; addresses: number } | null;
  dns: { records: number; zones: number } | null;
  dhcp: { ranges: number } | null;
  findings: { code: string; severity: string; catalogRef: string; count: number }[];
  fullest: { id: string; network: string; name: string | null; used: number; usable: number; pct: number }[];
  imports: { source: string; platform: string; finishedAt: string }[];
}

export function ExecutiveDashboard({ api, customerId, customerName, onOpen }: { api: ApiClient; customerId: string | undefined; customerName: string; onOpen(screen: string): void }) {
  const { data, error } = useLoad<Dashboard>(api, customerId ? `/customers/${customerId}/dashboard` : undefined);
  if (error) return <section className="page"><h1>Executive dashboard</h1><p className="ferr">{error}</p></section>;
  if (!data) return <section className="page"><h1>Executive dashboard</h1><p className="muted">Loading {customerName}…</p></section>;
  const sev = (s: string) => data.findings.filter(f => f.severity === s).reduce((n, f) => n + f.count, 0);
  const maxF = Math.max(1, ...data.findings.map(f => f.count));
  const used = data.ipam ? Number(data.ipam.used) : 0, usable = data.ipam ? Number(data.ipam.usable) : 0;
  return (
    <section className="page dash">
      <h1>Executive dashboard</h1>
      <p className="lead">{customerName}: one view of address space, DHCP, DNS and the problems SyNECC found, across every platform.</p>
      <div className="kpis">
        {data.ipam && <div className="kpi"><span>{fmt(data.ipam.subnets)}</span>Subnets ({fmt(data.ipam.v6)} IPv6)</div>}
        {data.ipam && <div className="kpi"><span>{fmt(data.ipam.addresses)}</span>IP addresses</div>}
        {data.ipam && <div className="kpi"><span>{usable ? Math.round((100 * used) / usable) : 0}%</span>IPv4 space in use ({fmt(used)} of {fmt(usable)})</div>}
        {data.dhcp && <div className="kpi"><span>{fmt(data.dhcp.ranges)}</span>DHCP ranges</div>}
        {data.dns && <div className="kpi"><span>{fmt(data.dns.records)}</span>DNS records in {fmt(data.dns.zones)} zones</div>}
        <button className="kpi sev-critical link-kpi" onClick={() => onOpen("issues")}><span>{fmt(sev("critical"))}</span>Critical findings</button>
        <button className="kpi sev-warning link-kpi" onClick={() => onOpen("issues")}><span>{fmt(sev("warning"))}</span>Warnings</button>
      </div>
      <div className="dash-grid">
        <div className="card">
          <h2>Findings by check</h2>
          {data.findings.length === 0 && <p className="muted">No findings. Import data to run the checks.</p>}
          <ul className="bars">
            {data.findings.map(f => (
              <li key={f.code} onClick={() => onOpen(f.catalogRef.startsWith("M05") ? "overlaps" : "issues")} title="Open the list">
                <span className="bar-label">{FINDING_LABELS[f.code] ?? f.code}</span>
                <span className="bar-track"><span className={`bar sev-${f.severity}`} style={{ width: `${(100 * f.count) / maxF}%` }} /></span>
                <span className="bar-value">{fmt(f.count)}</span>
              </li>
            ))}
          </ul>
        </div>
        <div className="card">
          <h2>Fullest subnets</h2>
          <table className="dgrid compact-table">
            <thead><tr><th>Subnet</th><th>Name</th><th>In use</th></tr></thead>
            <tbody>
              {data.fullest.map(s => (
                <tr key={s.id}><td className="mono">{s.network}</td><td>{s.name}</td>
                  <td><span className="meter"><span style={{ width: `${Math.min(100, s.pct)}%` }} className={s.pct >= 90 ? "crit" : s.pct >= 75 ? "warn" : "good"} /><em>{s.pct}% ({fmt(s.used)}/{fmt(Number(s.usable))})</em></span></td></tr>
              ))}
            </tbody>
          </table>
          <h2>Latest imports</h2>
          <ul className="plain small">{data.imports.map(i => <li key={i.source + i.finishedAt}><span className="mono">{i.source}</span> <span className="muted">{i.finishedAt?.replace("T", " ").slice(0, 16)} UTC</span></li>)}</ul>
        </div>
      </div>
    </section>
  );
}
