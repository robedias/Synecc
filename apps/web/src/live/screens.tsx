/**
 * Live MVP screens on the API: issues and conflicts (M05.4, M06.4, M07), DHCP scopes and ranges (M06.1),
 * DNS records (M07.2) and the executive dashboard (M12.1). All read-only (v1).
 */
import { useEffect, useMemo, useState } from "react";
import { CrudPage } from "../crud/CrudPage";
import type { EntityDef, Row } from "../engine/types";
import type { ApiClient } from "./api";
import { LocationSection } from "./Sites";
import { UtilisationTrend } from "./Imports";
import { useOpenRequest } from "../shell/common";

export const FINDING_LABELS: Record<string, string> = {
  IP_CONFLICT: "IP conflict (different MACs)",
  DUPLICATE_SUBNET_ACROSS_SOURCES: "Subnet defined in several platforms",
  NESTED_NETWORK: "Network inside another network",
  DUPLICATE_MAC: "MAC on several addresses",
  SUBNET_FULL: "Subnet full (critical threshold)",
  SUBNET_UNUSED: "Unused subnet (reclaim)",
  DHCP_RANGE_OUTSIDE_SUBNET: "DHCP range crosses subnet boundary",
  DHCP_RANGE_OVERLAP: "Overlapping DHCP ranges",
  FIXED_IN_DHCP_POOL: "Fixed address inside DHCP pool",
  A_WITHOUT_PTR: "A/AAAA without PTR",
  OUTSIDE_SUBNETS: "DNS record outside every subnet",
  CNAME_DANGLING: "CNAME to a missing name",
  ZONE_EMPTY: "Empty zone",
  ZONE_UNSIGNED_PUBLIC: "Public zone without DNSSEC",
  IPV6_NO_DNS: "IPv6 subnet without AAAA records",
  DEVICE_END_OF_LIFE: "Device past end of support",
  LICENCE_EXPIRING: "Licence expiring (60 days)",
  LICENCE_EXPIRED: "Licence expired",
  DEVICE_DOWN: "Device down",
  DEVICE_NOT_IN_DNS: "Device without DNS name",
  DEVICE_NOT_IN_IPAM: "Device address not in IPAM",
  SITE_ATTRIBUTE_CONFLICT: "Site attributes disagree",
  NETWORK_WITHOUT_SITE: "Network without a site",
  DEVICE_SITE_MISMATCH: "Device in another site's subnet",
  DHCP_ROUTER_OUTSIDE_SUBNET: "DHCP router outside its subnet",
  DHCP_LEASE_CONFLICT: "Lease on a reserved address",
  SUBNET_HIGH: "Subnet above warning threshold",
  DHCP_RANGE_FULL: "DHCP range full (critical threshold)",
  DHCP_RANGE_HIGH: "DHCP range above warning threshold",
  DNS_RECORD_STALE: "Stale DNS record",
  DHCP_OPTION_DRIFT: "DHCP option differs from the server",
  DHCP_FAILOVER_DEGRADED: "DHCP failover degraded",
  CMDB_OUTSIDE_SUBNETS: "CMDB item outside every network",
  CMDB_NAME_MISMATCH: "CMDB name differs from DNS",
  CMDB_NOT_IN_IPAM: "CMDB address not in IPAM"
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
interface Finding { id: string; code: string; severity: string; catalogRef: string; objectType: string; subject: string; detail: string; sources: string[];
  status: string; firstSeenAt: string; lastSeenAt: string; comment: string | null; acknowledgedBy: string | null; acknowledgedAt: string | null; acceptedUntil: string | null; canAct: boolean }
const STATUS_LABEL: Record<string, string> = { open: "Open", acknowledged: "Acknowledged", accepted_risk: "Accepted risk" };
interface FindingsResponse { summary: { code: string; severity: string; catalogRef: string; count: number }[]; items: Finding[]; truncated: boolean }

const findingEntity: EntityDef = {
  id: "findings", singular: "finding", plural: "findings", readOnly: true,
  readOnlyReason: "Found by SyNECC's checks on the imported data after every import. Fix it on the platform; v1 never writes back.",
  fields: [
    { key: "health", label: "Severity", type: "select", options: ["Critical", "Warning", "Info"], filter: "select" },
    { key: "status", label: "Status", type: "select", options: ["Open", "Acknowledged", "Accepted risk"], filter: "select" },
    { key: "check", label: "Check", type: "select", options: Object.values(FINDING_LABELS), filter: "select" },
    { key: "subject", label: "Object", type: "text", mono: true, filter: "text" },
    { key: "detail", label: "Detail", type: "text", filter: "text" },
    { key: "objectType", label: "Type", type: "select", options: ["subnet", "address", "range", "record", "zone", "device", "site", "option", "lease", "server", "cmdb"], filter: "select" },
    { key: "firstSeen", label: "First seen (UTC)", type: "text", filter: "text" },
    { key: "lastSeen", label: "Last seen (UTC)", type: "text", inGrid: false },
    { key: "note", label: "Comment", type: "text", filter: "text", inGrid: false },
    { key: "sources", label: "Platforms", type: "text", filter: "text" },
    { key: "module", label: "Module", type: "text", filter: "text" }
  ],
  titleOf: r => `${String(r.check ?? "")}: ${String(r.subject ?? "")}`,
  blank: () => ({})
};

/** Acknowledge, reopen or accept the risk of a finding (operators of the module). */
function FindingActions({ api, customerId, finding, onChanged }: { api: ApiClient; customerId: string; finding: Finding; onChanged(): void }) {
  const [comment, setComment] = useState(finding.comment ?? "");
  const [until, setUntil] = useState(new Date(Date.now() + 90 * 86400000).toISOString().slice(0, 10));
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | undefined>();
  const [busy, setBusy] = useState(false);
  const act = async (status: string) => {
    setBusy(true); setMsg(undefined);
    try {
      await api.post(`/customers/${customerId}/findings/${finding.id}/status`, { status, comment: comment || undefined, ...(status === "accepted_risk" ? { until } : {}) });
      setMsg({ ok: true, text: status === "open" ? "Reopened." : status === "acknowledged" ? "Acknowledged." : `Risk accepted until ${until}.` });
      onChanged();
    } catch (e) { setMsg({ ok: false, text: e instanceof Error ? e.message : "Could not change the finding" }); } finally { setBusy(false); }
  };
  return (
    <section className="connector-actions" data-tour="finding-actions">
      <h3>Status: {STATUS_LABEL[finding.status] ?? finding.status}</h3>
      <p className="muted small">First seen {finding.firstSeenAt.replace("T", " ").slice(0, 16)} UTC, last seen {finding.lastSeenAt.replace("T", " ").slice(0, 16)} UTC
        {finding.acknowledgedBy ? ` · by ${finding.acknowledgedBy}` : ""}{finding.acceptedUntil ? ` · accepted until ${finding.acceptedUntil.slice(0, 10)}` : ""}</p>
      {finding.canAct ? (
        <>
          <label className="field">Comment or reason<textarea rows={2} value={comment} onChange={e => setComment(e.target.value)} maxLength={2000} /></label>
          <div className="row">
            {finding.status !== "acknowledged" && <button type="button" className="btn neutral sm" disabled={busy} onClick={() => void act("acknowledged")}>Acknowledge</button>}
            {finding.status !== "open" && <button type="button" className="btn neutral sm" disabled={busy} onClick={() => void act("open")}>Reopen</button>}
            <label className="small">Accept the risk until <input type="date" value={until} onChange={e => setUntil(e.target.value)} /></label>
            <button type="button" className="btn secondary sm" disabled={busy || comment.trim().length < 3} onClick={() => void act("accepted_risk")}>Accept risk</button>
          </div>
          <p className="muted small">An accepted risk needs a reason, lasts at most a year and survives imports; it no longer raises alerts. Every change is in the Audit log.</p>
        </>
      ) : <p className="muted small">Operators of this module can acknowledge the finding or accept the risk; your role can view it.</p>}
      {msg && <p className={msg.ok ? "notice" : "notice error-note"}>{msg.text}</p>}
    </section>
  );
}

export function Issues({ api, customerId, scope, title, description, onRecordTitle, onDirtyChange }: Common & { scope?: string; title: string; description: string }) {
  const [tick, setTick] = useState(0);
  const { data, error, loading } = useLoad<FindingsResponse>(api, customerId ? `/customers/${customerId}/findings${scope ? `?prefix=${scope}` : ""}${tick ? `${scope ? "&" : "?"}r=${tick}` : ""}` : undefined);
  const rows = useMemo<Row[]>(() => (data?.items ?? []).map(f => ({
    id: f.id, health: SEVERITY(f.severity), check: FINDING_LABELS[f.code] ?? f.code, subject: f.subject, detail: f.detail,
    objectType: f.objectType, sources: f.sources.join(", "), module: f.catalogRef, status: STATUS_LABEL[f.status] ?? f.status,
    firstSeen: f.firstSeenAt.replace("T", " ").slice(0, 16), lastSeen: f.lastSeenAt.replace("T", " ").slice(0, 16), note: f.comment ?? undefined
  })), [data]);
  const byId = useMemo(() => new Map((data?.items ?? []).map(f => [f.id, f])), [data]);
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
        description={description + " Each finding keeps its first-seen date across imports; fixed ones move to the history." + (data?.truncated ? " Showing the first 20,000 findings." : "")} loading={loading}
        onRecordTitle={onRecordTitle} onDirtyChange={onDirtyChange}
        extra={customerId ? row => { const f = byId.get(row.id); return f ? <FindingActions api={api} customerId={customerId} finding={f} onChanged={() => setTick(t => t + 1)} /> : null; } : undefined} />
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
  const found = useOpenRequest();
  const [q, setQ] = useState(found?.entity === "records" ? found.label : "");
  const [type, setType] = useState("");
  const [applied, setApplied] = useState({ q, type: "" });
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

/* ---------- IP addresses (M05.3) ---------- */
interface ApiAddress { ip: string; kinds: string[]; sources: string[]; macs: string[]; hosts: string[]; names: string[] | null; ptr: string[] | null; device: string | null; cmdb: string[] | null; subnet: string | null; site: string | null; codes: string[] | null }
const addressEntity: EntityDef = {
  id: "addresses", singular: "IP address", plural: "IP addresses", readOnly: true, readOnlyReason: "Joined from every platform of this customer. SyNECC v1 never writes back.",
  fields: [
    { key: "ip", label: "Address", type: "text", mono: true, filter: "text" },
    { key: "subnet", label: "Subnet", type: "text", mono: true, filter: "text" },
    { key: "site", label: "Site", type: "text", filter: "text" },
    { key: "hosts", label: "Host name (IPAM)", type: "text", filter: "text" },
    { key: "names", label: "DNS (A/AAAA)", type: "text", mono: true, filter: "text" },
    { key: "ptr", label: "Reverse (PTR)", type: "text", mono: true, filter: "text" },
    { key: "macs", label: "MAC", type: "text", mono: true, filter: "text" },
    { key: "kinds", label: "Type", type: "text", filter: "text" },
    { key: "device", label: "Device", type: "text", filter: "text" },
    { key: "cmdb", label: "CMDB item", type: "text", filter: "text" },
    { key: "health", label: "Health", type: "select", options: ["Warning", "Info", "OK"], filter: "select" },
    { key: "issues", label: "Findings", type: "text", filter: "text" },
    { key: "sources", label: "Platforms", type: "text", filter: "text" }
  ],
  titleOf: r => String(r.ip ?? ""),
  blank: () => ({})
};

/** Address inventory (M05.3); with `reserved` it is the DHCP screen of fixed addresses and reservations (M06.2). */
export function Addresses({ api, customerId, onRecordTitle, onDirtyChange, reserved }: Common & { reserved?: boolean }) {
  const found = useOpenRequest();
  const [q, setQ] = useState(found?.entity === "addresses" && !reserved ? found.label : "");
  const [kind, setKind] = useState(reserved ? "fixed,host,reservation" : "");
  const [applied, setApplied] = useState({ q, kind: reserved ? "fixed,host,reservation" : "" });
  useEffect(() => { const t = setTimeout(() => setApplied({ q, kind }), 400); return () => clearTimeout(t); }, [q, kind]);
  const params = new URLSearchParams({ limit: "5000", ...(applied.q ? { q: applied.q } : {}), ...(applied.kind ? { kind: applied.kind } : {}) });
  const { data, error, loading } = useLoad<{ items: ApiAddress[]; total: number; access: { dns: boolean } }>(api, customerId ? `/customers/${customerId}/addresses?${params.toString()}` : undefined);
  const rows = useMemo<Row[]>(() => (data?.items ?? []).map(a => {
    const codes = a.codes ?? [];
    return {
      id: a.ip, ip: a.ip, subnet: a.subnet ?? undefined, site: a.site ?? undefined, hosts: a.hosts.join(", ") || undefined, names: (a.names ?? []).join(", ") || undefined,
      ptr: (a.ptr ?? []).join(", ") || undefined, macs: a.macs.join(", ") || undefined, kinds: a.kinds.join(", "), device: a.device ?? undefined, cmdb: (a.cmdb ?? []).join(", ") || undefined,
      health: codes.includes("IP_CONFLICT") ? "Warning" : codes.length ? "Info" : "OK", issues: codes.map(c => FINDING_LABELS[c] ?? c).join("; ") || undefined,
      sources: a.sources.join(", ")
    };
  }), [data]);
  return (
    <>
      {error && <p className="notice error-note">{error}</p>}
      <div className="server-search">
        <label>Search all addresses <input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="Address prefix, host name or MAC, for example 10.12. or printer" /></label>
        <label>Type <select value={kind} onChange={e => setKind(e.target.value)}>{reserved ? <option value="fixed,host,reservation">Fixed and reservations</option> : <option value="">Any</option>}{!reserved && <option value="ipam">IPAM</option>}<option value="fixed">Fixed</option><option value="host">Host</option><option value="reservation">Reservation</option></select></label>
        {data && <span className="muted small">{fmt(data.total)} address{data.total === 1 ? "" : "es"}{data.total > rows.length ? `, showing the first ${fmt(rows.length)}` : ""}{data.access.dns ? "" : " · no DNS access: names hidden"}</span>}
      </div>
      <CrudPage entity={addressEntity} rows={rows} setRows={() => undefined} roleCanEdit={false} title={reserved ? "Fixed addresses and reservations" : "IP addresses"} loading={loading}
        description={reserved ? "Every fixed address, host address and DHCP reservation from every platform, with MAC, DNS names, subnet, site and findings (for example a reservation inside a dynamic pool or a lease for another MAC)."
          : "Every address known in any platform, one row per IP: IPAM and DHCP records, DNS names both ways, MAC, the device that owns it, the subnet and site it sits in."}
        onRecordTitle={onRecordTitle} onDirtyChange={onDirtyChange} />
    </>
  );
}

/* ---------- Devices (M09.1) ---------- */
interface ApiDevice { id: string; hostname: string; mgmtIp: string | null; role: string; vendor: string | null; model: string | null; os: string | null; osVersion: string | null;
  serial: string | null; site: string | null; status: string; lastSeen: string | null; endOfLife: string | null; licenceExpiry: string | null; source: string; interfaces: number;
  codes: string[] | null; findings: number; worst: number | null; location: Record<string, string>; attributes: Record<string, string>; siteName: string | null }
const deviceEntity: EntityDef = {
  id: "devices", singular: "device", plural: "devices", readOnly: true, readOnlyReason: "Discovered or imported devices. SyNECC v1 never changes device configuration.",
  fields: [
    { key: "hostname", label: "Hostname", type: "text", mono: true, filter: "text" },
    { key: "mgmtIp", label: "Management IP", type: "text", mono: true, filter: "text" },
    { key: "role", label: "Role", type: "select", options: ["Router", "Switch", "Firewall", "Wlc", "Access-point", "Load-balancer", "Ddi-appliance", "Server", "Other"], filter: "select" },
    { key: "vendor", label: "Vendor", type: "text", filter: "text" },
    { key: "model", label: "Model", type: "text", filter: "text" },
    { key: "osVersion", label: "OS version", type: "text", filter: "text" },
    { key: "site", label: "Site", type: "text", filter: "text" },
    { key: "location", label: "Location", type: "text", filter: "text", inGrid: false },
    { key: "declaredSite", label: "Site on the device", type: "text", filter: "text", inGrid: false },
    { key: "status", label: "Status", type: "select", options: ["Up", "Down", "Unknown"], filter: "select" },
    { key: "health", label: "Health", type: "select", options: ["Critical", "Warning", "Info", "OK"], filter: "select" },
    { key: "issues", label: "Findings", type: "text", filter: "text" },
    { key: "endOfLife", label: "End of support", type: "date", filter: "date" },
    { key: "licenceExpiry", label: "Licence expiry", type: "date", filter: "date" },
    { key: "serial", label: "Serial", type: "text", mono: true, filter: "text", inGrid: false },
    { key: "lastSeen", label: "Last seen (UTC)", type: "text", inGrid: false },
    { key: "source", label: "Source", type: "text", filter: "text", inGrid: false }
  ],
  titleOf: r => String(r.hostname ?? ""),
  blank: () => ({})
};
const capWord = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function DeviceInterfaces({ api, customerId, deviceId }: { api: ApiClient; customerId: string; deviceId: string }) {
  const { data, error } = useLoad<{ items: { id: string; name: string; ip: string | null; mac: string | null; vlan: string | null; status: string; description: string | null; subnet: string | null }[] }>(api, `/customers/${customerId}/devices/${deviceId}/interfaces`);
  if (error) return <p className="ferr">{error}</p>;
  if (!data) return <p className="muted small">Loading interfaces…</p>;
  return (
    <section className="endpoints">
      <header><h3>Interfaces <span className="muted">({data.items.length})</span></h3></header>
      <div className="ep-scroll">
        <table className="dgrid ep">
          <thead><tr><th>Interface</th><th>Status</th><th>IP</th><th>Subnet</th><th>VLAN</th><th>MAC</th><th>Description</th></tr></thead>
          <tbody>{data.items.map(i => (
            <tr key={i.id}><td className="mono">{i.name}</td><td><span className={`pill ${i.status === "up" ? "good" : i.status === "down" ? "crit" : "warn"}`}>{i.status}</span></td>
              <td className="mono">{i.ip}</td><td className="mono">{i.subnet}</td><td>{i.vlan}</td><td className="mono">{i.mac}</td><td>{i.description}</td></tr>))}</tbody>
        </table>
      </div>
    </section>
  );
}

export function Devices({ api, customerId, onRecordTitle, onDirtyChange }: Common) {
  const { data, error, loading } = useLoad<{ items: ApiDevice[] }>(api, customerId ? `/customers/${customerId}/devices` : undefined);
  const rows = useMemo<Row[]>(() => (data?.items ?? []).map(d => ({
    id: d.id, hostname: d.hostname, mgmtIp: d.mgmtIp ?? undefined, role: capWord(d.role), vendor: d.vendor ?? undefined, model: d.model ?? undefined,
    osVersion: [d.os, d.osVersion].filter(Boolean).join(" ") || undefined, site: d.siteName ?? d.site ?? undefined, declaredSite: d.site ?? undefined,
    location: [d.location?.region, d.location?.country, d.location?.state, d.location?.city].filter(Boolean).join(" › ") || undefined,
    attrs: JSON.stringify(d.attributes ?? {}), loc: JSON.stringify(d.location ?? {}), status: capWord(d.status),
    health: d.worst === 1 ? "Critical" : d.worst === 2 ? "Warning" : d.worst === 3 ? "Info" : "OK",
    issues: (d.codes ?? []).map(c => FINDING_LABELS[c] ?? c).join("; ") || undefined,
    endOfLife: d.endOfLife?.slice(0, 10), licenceExpiry: d.licenceExpiry?.slice(0, 10), serial: d.serial ?? undefined,
    lastSeen: d.lastSeen?.replace("T", " ").slice(0, 16), source: d.source
  })), [data]);
  return (
    <>
      {error && <p className="notice error-note">{error}</p>}
      <CrudPage entity={deviceEntity} rows={rows} setRows={() => undefined} roleCanEdit={false} title="Devices" loading={loading}
        description="Routers, switches, firewalls and controllers with lifecycle, licence and health. Open a device to see its interfaces and the subnets they sit in."
        onRecordTitle={onRecordTitle} onDirtyChange={onDirtyChange}
        extra={customerId ? row => <><LocationSection row={row} /><DeviceInterfaces api={api} customerId={customerId} deviceId={row.id} /></> : undefined} />
    </>
  );
}

/* ---------- Executive dashboard ---------- */
interface Dashboard {
  access: { ipam: boolean; dns: boolean; dhcp: boolean };
  ipam: { subnets: number; containers: number; v6: number; used: number; usable: number; addresses: number } | null;
  dns: { records: number; zones: number } | null;
  dhcp: { ranges: number } | null;
  devices: { n: number; down: number } | null;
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
        {data.ipam && <div className="kpi"><span>{usable ? Math.round((100 * used) / usable) : 0}%</span>IPv4 space in use ({fmt(used)} of {fmt(usable)}){customerId && <UtilisationTrend api={api} customerId={customerId} />}</div>}
        {data.dhcp && <div className="kpi"><span>{fmt(data.dhcp.ranges)}</span>DHCP ranges</div>}
        {data.dns && <div className="kpi"><span>{fmt(data.dns.records)}</span>DNS records in {fmt(data.dns.zones)} zones</div>}
        {data.devices && <button className="kpi link-kpi" onClick={() => onOpen("devices")}><span>{fmt(data.devices.n)}</span>Devices ({fmt(data.devices.down)} down)</button>}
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

/* ---------- CMDB items (M04.6) ---------- */
interface ApiCi { id: string; ciKey: string; name: string; ciClass: string | null; ip: string | null; mac: string | null; fqdn: string | null; site: string | null; owner: string | null;
  environment: string | null; os: string | null; status: string | null; source: string; subnet: string | null; networkSite: string | null; dns: string[] | null; codes: string[] | null }
const ciEntity: EntityDef = {
  id: "cmdb", singular: "CMDB item", plural: "CMDB items", readOnly: true, readOnlyReason: "Read from the customer's CMDB. SyNECC never writes to the CMDB.",
  fields: [
    { key: "name", label: "Name", type: "text", mono: true, filter: "text" },
    { key: "ip", label: "Address", type: "text", mono: true, filter: "text" },
    { key: "subnet", label: "Network", type: "text", mono: true, filter: "text" },
    { key: "dns", label: "DNS name", type: "text", mono: true, filter: "text" },
    { key: "ciClass", label: "Class", type: "text", filter: "text" },
    { key: "site", label: "Site (CMDB)", type: "text", filter: "text" },
    { key: "networkSite", label: "Site (network)", type: "text", filter: "text" },
    { key: "environment", label: "Environment", type: "text", filter: "text" },
    { key: "owner", label: "Owner", type: "text", filter: "text" },
    { key: "health", label: "Health", type: "select", options: ["Warning", "Info", "OK"], filter: "select" },
    { key: "issues", label: "Findings", type: "text", filter: "text" },
    { key: "os", label: "OS", type: "text", filter: "text", inGrid: false },
    { key: "status", label: "Status", type: "text", filter: "text", inGrid: false },
    { key: "mac", label: "MAC", type: "text", mono: true, inGrid: false },
    { key: "ciKey", label: "CMDB id", type: "text", mono: true, inGrid: false },
    { key: "source", label: "Source", type: "text", filter: "text", inGrid: false }
  ],
  titleOf: r => String(r.name ?? ""),
  blank: () => ({})
};

export function CmdbItems({ api, customerId, onRecordTitle, onDirtyChange }: Common) {
  const { data, error, loading } = useLoad<{ items: ApiCi[] }>(api, customerId ? `/customers/${customerId}/cmdb` : undefined);
  const rows = useMemo<Row[]>(() => (data?.items ?? []).map(c => {
    const codes = c.codes ?? [];
    return {
      id: c.id, name: c.name, ip: c.ip ?? undefined, subnet: c.subnet ?? undefined, dns: (c.dns ?? []).join(", ") || undefined, ciClass: c.ciClass ?? undefined, site: c.site ?? undefined,
      networkSite: c.networkSite ?? undefined, environment: c.environment ?? undefined, owner: c.owner ?? undefined,
      health: codes.includes("CMDB_OUTSIDE_SUBNETS") ? "Warning" : codes.length ? "Info" : "OK", issues: codes.map(x => FINDING_LABELS[x] ?? x).join("; ") || undefined,
      os: c.os ?? undefined, status: c.status ?? undefined, mac: c.mac ?? undefined, ciKey: c.ciKey, source: c.source
    };
  }), [data]);
  return (
    <>
      {error && <p className="notice error-note">{error}</p>}
      <CrudPage entity={ciEntity} rows={rows} setRows={() => undefined} roleCanEdit={false} title="CMDB items" loading={loading}
        description="Configuration items read from the company's CMDB (CSV export or ServiceNow), matched with the network they sit in, the DNS name of their address and IPAM. Items outside every network, names that differ from DNS and addresses missing from IPAM are flagged."
        onRecordTitle={onRecordTitle} onDirtyChange={onDirtyChange} />
    </>
  );
}