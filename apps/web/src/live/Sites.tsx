/**
 * Sites and locations (catalogue M09.2, M05.8) and the DHCP screens (M06.2, M06.3, M06.5).
 * The tree is Region > Country > State > City > Site, built by SyNECC from the attributes every platform carries
 * (Infoblox extensible attributes, Universal DDI tags, Microsoft IPAM custom fields, discovery). Opening a level
 * lists the sites under it; opening a site shows everything correlated to it. Everything is read-only (v1) and
 * filtered by the person's grants: a section the person may not see stays empty and says why.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { ChevronDown, ChevronRight, FileSpreadsheet, MapPin, Search } from "lucide-react";
import { CrudPage, type CrudOps } from "../crud/CrudPage";
import type { Values } from "../engine/form";
import type { EntityDef, Row } from "../engine/types";
import { useExcelExport, useOpenRequest, useToast } from "../shell/common";
import type { ApiClient } from "./api";
import { FINDING_LABELS } from "./screens";

type Cell = string | number | null | undefined;
type Rec = Record<string, unknown>;
interface Grants { ipam: boolean; dhcp: boolean; dns: boolean; devices: boolean }
interface ApiSite { id: string; name: string; region: string | null; country: string | null; state: string | null; city: string | null; address: string | null;
  buildings: string[]; sources: string[]; conflicts: Record<string, string[]>; networks: number; networksV4: number; used: number | string; usable: number | string;
  vlans: number; ranges: number; leases: number; devices: number; devicesDown: number; findings: number; critical: number }
interface SitesResponse { access: Grants; items: ApiSite[]; unassigned: { networks: number; devices: number; ranges: number } }
interface SiteDetail { access: Grants; site: ApiSite & { refreshedAt?: string }; networks: Rec[]; vlans: Rec[]; ranges: Rec[]; options: Rec[]; reserved: Rec[]; leases: Rec[]; devices: Rec[]; interfaces: Rec[]; findings: Rec[]; limit: number }

const fmt = (n: unknown) => Number(n ?? 0).toLocaleString("en-GB");
const LEVELS = ["region", "country", "state", "city"] as const;
const NOT_SET = "(not set)";
const when = (v: unknown) => (typeof v === "string" ? v.replace("T", " ").slice(0, 16) : undefined);

function useLoad<T>(api: ApiClient, path: string | undefined) {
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

/* ---------- Tree ---------- */
interface Node { key: string; label: string; level: number; path: string[]; children: Node[]; sites: ApiSite[] }

function buildTree(sites: readonly ApiSite[]): Node[] {
  const root: Node = { key: "", label: "", level: -1, path: [], children: [], sites: [] };
  for (const s of sites) {
    let n = root;
    LEVELS.forEach((lv, i) => {
      const label = s[lv] ?? NOT_SET;
      const path = [...n.path, label];
      let c = n.children.find(x => x.label === label);
      if (!c) { c = { key: path.join("\u0001"), label, level: i, path, children: [], sites: [] }; n.children.push(c); }
      c.sites.push(s);
      n = c;
    });
  }
  const sort = (ns: Node[]) => { ns.sort((a, b) => (a.label === NOT_SET ? 1 : b.label === NOT_SET ? -1 : a.label.localeCompare(b.label))); ns.forEach(x => sort(x.children)); };
  sort(root.children);
  return root.children;
}

type Pick = { kind: "node"; path: string[] } | { kind: "site"; id: string };

function Tree({ nodes, pick, setPick, open, toggle, filter }: { nodes: Node[]; pick: Pick | undefined; setPick(p: Pick): void; open: Set<string>; toggle(k: string): void; filter: string }) {
  const match = (s: ApiSite) => !filter || [s.name, s.city, s.state, s.country, s.region, s.address, ...s.buildings].some(v => v?.toLowerCase().includes(filter));
  const render = (n: Node) => {
    const sites = n.sites.filter(match);
    if (!sites.length) return null;
    const isOpen = open.has(n.key) || !!filter;
    const selected = pick?.kind === "node" && pick.path.join("\u0001") === n.key;
    return (
      <li key={n.key}>
        <div className={`tree-row ${selected ? "on" : ""}`} style={{ paddingLeft: 4 + n.level * 14 }}>
          <button className="tree-twist" aria-label={isOpen ? "Collapse" : "Expand"} aria-expanded={isOpen} onClick={() => toggle(n.key)}>{isOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}</button>
          <button className="tree-label" onClick={() => { setPick({ kind: "node", path: n.path }); if (!open.has(n.key)) toggle(n.key); }}>
            <span className="tree-level">{["Region", "Country", "State", "City"][n.level]}</span> {n.label}
          </button>
          <span className="tree-count" title="Sites">{sites.length}</span>
        </div>
        {isOpen && (
          <ul>
            {n.level < LEVELS.length - 1 ? n.children.map(render) : sites.map(s => (
              <li key={s.id}>
                <div className={`tree-row site ${pick?.kind === "site" && pick.id === s.id ? "on" : ""}`} style={{ paddingLeft: 22 + (n.level + 1) * 14 }}>
                  <button className="tree-label" onClick={() => setPick({ kind: "site", id: s.id })}><MapPin size={13} aria-hidden="true" /> {s.name}</button>
                  {s.critical > 0 ? <span className="tree-count crit" title="Critical findings">{s.critical}</span> : s.findings > 0 ? <span className="tree-count warn" title="Findings">{s.findings}</span> : null}
                </div>
              </li>
            ))}
          </ul>
        )}
      </li>
    );
  };
  return <ul className="tree">{nodes.map(render)}</ul>;
}

/* ---------- Generic read-only table with filter and Excel export ---------- */
interface Col { key: string; label: string; mono?: boolean; num?: boolean; render?: (r: Rec) => Cell }
const cellOf = (c: Col, r: Rec): Cell => (c.render ? c.render(r) : (Array.isArray(r[c.key]) ? (r[c.key] as unknown[]).join(", ") : (r[c.key] as Cell)));

function Table({ title, cols, rows, empty, onOpen }: { title: string; cols: Col[]; rows: Rec[]; empty: string; onOpen?: (r: Rec) => void }) {
  const [q, setQ] = useState("");
  const excel = useExcelExport();
  const toast = useToast();
  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    return t ? rows.filter(r => cols.some(c => String(cellOf(c, r) ?? "").toLowerCase().includes(t))) : rows;
  }, [rows, q, cols]);
  const max = 1000;
  return (
    <div className="site-table">
      <div className="toolbar">
        <label className="search"><Search size={15} aria-hidden="true" /><input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder={`Filter ${title.toLowerCase()}…`} aria-label={`Filter ${title}`} /></label>
        <span className="muted small">{fmt(shown.length)} of {fmt(rows.length)}</span>
        <span className="grow" />
        {excel && <button className="btn neutral sm" disabled={!shown.length} onClick={() => void excel(title, cols.map(c => ({ key: c.key, label: c.label, type: c.num ? "number" as const : "text" as const })),
          shown.map(r => Object.fromEntries(cols.map(c => { const v = cellOf(c, r); return [c.key, v === undefined ? null : typeof v === "number" ? v : v === null ? null : String(v)]; }))))
          .then(() => toast(`Exported ${shown.length} rows to Excel.`, "info"), (e: unknown) => toast(e instanceof Error ? e.message : "Excel export failed", "crit"))}><FileSpreadsheet size={15} /> Excel</button>}
      </div>
      <div className="ep-scroll">
        <table className="dgrid ep">
          <thead><tr>{cols.map(c => <th key={c.key}>{c.label}</th>)}</tr></thead>
          <tbody>
            {shown.slice(0, max).map((r, i) => (
              <tr key={String(r.id ?? i)} className={onOpen ? "clickable" : undefined} onClick={onOpen ? () => onOpen(r) : undefined}>
                {cols.map(c => <td key={c.key} className={c.mono ? "mono" : c.num ? "num" : undefined}>{cellOf(c, r)}</td>)}
              </tr>
            ))}
            {!shown.length && <tr><td colSpan={cols.length} className="empty">{empty}</td></tr>}
          </tbody>
        </table>
      </div>
      {shown.length > max && <p className="muted small">Showing the first {fmt(max)} rows here; Excel exports all {fmt(shown.length)}.</p>}
    </div>
  );
}

const pctOf = (used: unknown, usable: unknown) => (Number(usable) ? Math.min(100, Math.round((100 * Number(used ?? 0)) / Number(usable))) : undefined);

const SITE_COLS: Col[] = [
  { key: "name", label: "Site" }, { key: "city", label: "City" }, { key: "state", label: "State" }, { key: "country", label: "Country" }, { key: "region", label: "Region" },
  { key: "networks", label: "Networks", num: true }, { key: "pct", label: "IPv4 in use", num: true, render: r => { const p = pctOf(r.used, r.usable); return p === undefined ? undefined : `${p}%`; } },
  { key: "vlans", label: "VLANs", num: true }, { key: "ranges", label: "DHCP ranges", num: true }, { key: "leases", label: "Active leases", num: true },
  { key: "devices", label: "Devices", num: true }, { key: "findings", label: "Findings", num: true }
];

/* ---------- Site detail ---------- */
const TABS = ["Networks", "VLANs", "DHCP ranges", "DHCP options", "Fixed and reserved", "Leases", "Devices", "Interfaces", "Findings"] as const;
type Tab = (typeof TABS)[number];

function SiteDetailView({ api, customerId, siteId }: { api: ApiClient; customerId: string; siteId: string }) {
  const { data, error, loading } = useLoad<SiteDetail>(api, `/customers/${customerId}/sites/${siteId}`);
  const [tab, setTab] = useState<Tab>("Networks");
  if (error) return <p className="notice error-note">{error}</p>;
  if (!data || loading) return <p className="muted">Loading the site…</p>;
  const s = data.site;
  const a = data.access;
  const counts: Record<Tab, number> = { Networks: data.networks.length, VLANs: data.vlans.length, "DHCP ranges": data.ranges.length, "DHCP options": data.options.length,
    "Fixed and reserved": data.reserved.length, Leases: data.leases.length, Devices: data.devices.length, Interfaces: data.interfaces.length, Findings: data.findings.length };
  const noGrant = (need: string) => `You have no ${need} access for this company, so this list is empty.`;
  const nets = data.networks.filter(n => n.kind === "network");
  const used = nets.reduce((n, x) => n + Number(x.used ?? 0), 0), usable = nets.reduce((n, x) => n + Number(x.usable ?? 0), 0);
  const conflicts = Object.entries(s.conflicts ?? {});
  return (
    <div className="site-detail">
      <header className="site-head" data-tour="site-head">
        <div>
          <h2><MapPin size={18} aria-hidden="true" /> {s.name}</h2>
          <p className="muted small">{[s.region, s.country, s.state, s.city].filter(Boolean).join(" › ") || "No location attributes"}{s.address ? ` · ${s.address}` : ""}</p>
          {s.buildings?.length > 0 && <p className="small">Buildings: {s.buildings.join(", ")}</p>}
          {s.sources?.length > 0 && <p className="muted small">From: {s.sources.join(", ")}</p>}
        </div>
      </header>
      {conflicts.length > 0 && <p className="notice warn-note">The platforms disagree about this site: {conflicts.map(([k, v]) => `${k} is ${v.join(" or ")}`).join("; ")}. SyNECC shows the most common value; fix the attribute on the platform.</p>}
      <div className="kpis">
        <div className="kpi"><span>{fmt(nets.length)}</span>Networks</div>
        <div className="kpi"><span>{usable ? `${Math.round((100 * used) / usable)}%` : "–"}</span>IPv4 in use ({fmt(used)} of {fmt(usable)})</div>
        <div className="kpi"><span>{fmt(data.vlans.length)}</span>VLANs</div>
        <div className="kpi"><span>{fmt(data.ranges.filter(r => r.kind === "dhcp").length)}</span>DHCP ranges</div>
        <div className="kpi"><span>{fmt(data.leases.filter(l => l.state === "active").length)}</span>Active leases</div>
        <div className="kpi"><span>{fmt(data.devices.length)}</span>Devices ({fmt(data.devices.filter(d => d.status === "down").length)} down)</div>
        <div className={`kpi ${data.findings.some(f => f.severity === "critical") ? "sev-critical" : data.findings.length ? "sev-warning" : ""}`}><span>{fmt(data.findings.length)}</span>Findings</div>
      </div>
      <div className="tabs" role="tablist" aria-label="Site sections" data-tour="site-tabs">
        {TABS.map(t => <button key={t} role="tab" aria-selected={tab === t} className={tab === t ? "on" : ""} onClick={() => setTab(t)}>{t} <span className="muted">{fmt(counts[t])}</span></button>)}
      </div>
      {tab === "Networks" && <Table title={`${s.name} networks`} rows={data.networks} empty={a.ipam ? "No networks." : noGrant("IPAM")} cols={[
        { key: "network", label: "Network", mono: true }, { key: "name", label: "Name" }, { key: "kind", label: "Kind" }, { key: "vlan", label: "VLAN" }, { key: "building", label: "Building" },
        { key: "used", label: "In use", num: true }, { key: "pct", label: "Utilisation", num: true, render: r => { const p = pctOf(r.used, r.usable); return p === undefined ? undefined : `${p}%`; } },
        { key: "attributes", label: "Attributes", render: r => Object.entries((r.attributes ?? {}) as Record<string, string>).map(([k, v]) => `${k}=${v}`).join("; ") },
        { key: "findings", label: "Findings", num: true }, { key: "source", label: "Platform" }]} />}
      {tab === "VLANs" && <Table title={`${s.name} VLANs`} rows={data.vlans} empty={a.ipam || a.devices ? "No VLANs." : noGrant("IPAM or Devices")} cols={[
        { key: "vlanId", label: "VLAN", mono: true }, { key: "name", label: "Name" }, { key: "subnets", label: "Subnets", num: true }, { key: "interfaces", label: "Interfaces", num: true }, { key: "devices", label: "Devices", num: true }]} />}
      {tab === "DHCP ranges" && <Table title={`${s.name} DHCP ranges`} rows={data.ranges} empty={a.dhcp ? "No ranges." : noGrant("DHCP")} cols={[
        { key: "range", label: "Range", mono: true, render: r => `${String(r.start)} - ${String(r.end)}` }, { key: "name", label: "Name" }, { key: "kind", label: "Kind" },
        { key: "size", label: "Size", num: true }, { key: "activeLeases", label: "Active leases", num: true }, { key: "servers", label: "Servers" }, { key: "source", label: "Platform" }]} />}
      {tab === "DHCP options" && <Table title={`${s.name} DHCP options`} rows={data.options} empty={a.dhcp ? "No options set on this site's scopes (server and class options apply to every site)." : noGrant("DHCP")} cols={[
        { key: "target", label: "Set on", mono: true }, { key: "level", label: "Level" }, { key: "code", label: "Option", num: true }, { key: "name", label: "Name" }, { key: "value", label: "Value", mono: true },
        { key: "vendorClass", label: "Vendor class" }, { key: "userClass", label: "User class" }, { key: "server", label: "Server" }, { key: "source", label: "Platform" }]} />}
      {tab === "Fixed and reserved" && <Table title={`${s.name} fixed addresses and reservations`} rows={data.reserved} empty={a.ipam ? "No fixed addresses or reservations." : noGrant("IPAM")} cols={[
        { key: "ip", label: "Address", mono: true }, { key: "kind", label: "Type" }, { key: "mac", label: "MAC", mono: true }, { key: "hostname", label: "Host name" }, { key: "source", label: "Platform" }]} />}
      {tab === "Leases" && <Table title={`${s.name} leases`} rows={data.leases} empty={a.dhcp ? "No leases." : noGrant("DHCP")} cols={[
        { key: "ip", label: "Address", mono: true }, { key: "state", label: "State", render: r => String(r.state ?? "") }, { key: "mac", label: "MAC", mono: true }, { key: "hostname", label: "Host name" },
        { key: "starts", label: "Starts (UTC)", render: r => when(r.starts) }, { key: "ends", label: "Ends (UTC)", render: r => when(r.ends) }, { key: "server", label: "Server" }]} />}
      {tab === "Devices" && <Table title={`${s.name} devices`} rows={data.devices} empty={a.devices ? "No devices." : noGrant("Devices")} cols={[
        { key: "hostname", label: "Hostname", mono: true }, { key: "mgmtIp", label: "Management IP", mono: true }, { key: "role", label: "Role" }, { key: "vendor", label: "Vendor" }, { key: "model", label: "Model" },
        { key: "status", label: "Status" }, { key: "building", label: "Building" }, { key: "declaredSite", label: "Site on the device" }, { key: "interfaces", label: "Interfaces", num: true }]} />}
      {tab === "Interfaces" && <Table title={`${s.name} interfaces`} rows={data.interfaces} empty={a.devices ? "No interfaces." : noGrant("Devices")} cols={[
        { key: "device", label: "Device", mono: true }, { key: "name", label: "Interface", mono: true }, { key: "status", label: "Status" }, { key: "vlan", label: "VLAN" }, { key: "ip", label: "IP", mono: true },
        { key: "mac", label: "MAC", mono: true }, { key: "description", label: "Description" }]} />}
      {tab === "Findings" && <Table title={`${s.name} findings`} rows={data.findings} empty="No findings for this site." cols={[
        { key: "severity", label: "Severity" }, { key: "code", label: "Check", render: r => FINDING_LABELS[String(r.code)] ?? String(r.code) }, { key: "subject", label: "Object", mono: true }, { key: "detail", label: "Detail" }]} />}
      {Object.values(counts).some(n => n >= data.limit) && <p className="muted small">Lists are limited to {fmt(data.limit)} rows each.</p>}
    </div>
  );
}

export function Sites({ api, customerId, customerName }: { api: ApiClient; customerId: string | undefined; customerName: string }) {
  const { data, error, loading } = useLoad<SitesResponse>(api, customerId ? `/customers/${customerId}/sites` : undefined);
  const found = useOpenRequest();
  const [pick, setPick] = useState<Pick | undefined>(found?.entity === "sites" ? { kind: "site", id: found.id } : undefined);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [filter, setFilter] = useState("");
  const tree = useMemo(() => buildTree(data?.items ?? []), [data]);
  const toggle = useCallback((k: string) => setOpen(o => { const n = new Set(o); if (n.has(k)) n.delete(k); else n.add(k); return n; }), []);
  const [firstCustomer] = useState(customerId);
  useEffect(() => { if (customerId !== firstCustomer) { setPick(undefined); setOpen(new Set()); } }, [customerId, firstCustomer]);
  const sites = data?.items ?? [];
  const under = pick?.kind === "node" ? sites.filter(s => pick.path.every((v, i) => (s[LEVELS[i]!] ?? NOT_SET) === v)) : sites;
  const total = (k: keyof ApiSite) => sites.reduce((n, s) => n + Number(s[k] ?? 0), 0);

  return (
    <section className="page sites-page">
      <h1>Sites and locations</h1>
      <p className="lead">{customerName}: every site SyNECC found in the platforms' attributes (Infoblox extensible attributes, Universal DDI tags, Microsoft IPAM custom fields, discovery), with its networks, VLANs, DHCP, devices and findings. Open a region, country, state or city to compare its sites; open a site for the detail.</p>
      {error && <p className="notice error-note">{error}</p>}
      {loading && <p className="muted small">Loading sites…</p>}
      {data && (
        <div className="sites-layout">
          <aside className="sites-tree card" data-tour="site-tree">
            <label className="search"><Search size={15} aria-hidden="true" /><input type="search" value={filter} onChange={e => setFilter(e.target.value.toLowerCase())} placeholder="Find a site, city or building" aria-label="Find a site" /></label>
            <button className={`tree-all ${!pick ? "on" : ""}`} onClick={() => setPick(undefined)}>All sites <span className="tree-count">{sites.length}</span></button>
            <Tree nodes={tree} pick={pick} setPick={setPick} open={open} toggle={toggle} filter={filter} />
            {(data.unassigned.networks > 0 || data.unassigned.devices > 0) && (
              <button className={`tree-all none ${pick?.kind === "site" && pick.id === "none" ? "on" : ""}`} onClick={() => setPick({ kind: "site", id: "none" })}>
                No site <span className="tree-count warn" title="Networks and devices without a site">{data.unassigned.networks + data.unassigned.devices}</span>
              </button>
            )}
          </aside>
          <div className="sites-main">
            {pick?.kind === "site" && customerId ? <SiteDetailView key={pick.id} api={api} customerId={customerId} siteId={pick.id} /> : (
              <>
                <h2>{pick?.kind === "node" ? pick.path.join(" › ") : "All sites"}</h2>
                {!pick && (
                  <div className="kpis">
                    <div className="kpi"><span>{fmt(sites.length)}</span>Sites</div>
                    <div className="kpi"><span>{fmt(new Set(sites.map(s => s.country)).size)}</span>Countries</div>
                    <div className="kpi"><span>{fmt(total("networks"))}</span>Networks</div>
                    <div className="kpi"><span>{fmt(total("leases"))}</span>Active leases</div>
                    <div className="kpi"><span>{fmt(total("devices"))}</span>Devices</div>
                    <div className="kpi sev-warning"><span>{fmt(sites.filter(s => Object.keys(s.conflicts ?? {}).length).length)}</span>Sites with conflicting attributes</div>
                    {data.unassigned.networks > 0 && <button className="kpi link-kpi sev-info" onClick={() => setPick({ kind: "site", id: "none" })}><span>{fmt(data.unassigned.networks)}</span>Networks without a site</button>}
                  </div>
                )}
                {!data.access.devices && <p className="notice">You have no Devices access for this company: device counts are zero.</p>}
                {!data.access.dhcp && <p className="notice">You have no DHCP access for this company: DHCP counts are zero.</p>}
                <Table title={pick?.kind === "node" ? `Sites in ${pick.path[pick.path.length - 1]}` : "All sites"} rows={under as unknown as Rec[]} cols={SITE_COLS}
                  empty="No sites. Import data with location attributes (for example Site, Country, City) or map your attribute names under Administration > Location attributes."
                  onOpen={r => setPick({ kind: "site", id: String(r.id) })} />
              </>
            )}
          </div>
        </div>
      )}
    </section>
  );
}

/* ---------- DHCP leases (M06.5) ---------- */
interface ApiLease { id: string; ip: string; mac: string | null; clientId: string | null; hostname: string | null; state: string; starts: string | null; ends: string | null; server: string | null; source: string;
  subnet: string | null; site: string | null; range: string | null; codes: string[] | null }
const leaseEntity: EntityDef = {
  id: "leases", singular: "lease", plural: "leases", readOnly: true, readOnlyReason: "Imported from the customer's DHCP servers. SyNECC v1 never writes back.",
  fields: [
    { key: "ip", label: "Address", type: "text", mono: true, filter: "text" },
    { key: "state", label: "State", type: "select", options: ["Active", "Expired", "Free", "Backup", "Declined", "Abandoned", "Reserved", "Unknown"], filter: "select" },
    { key: "mac", label: "MAC", type: "text", mono: true, filter: "text" },
    { key: "hostname", label: "Host name", type: "text", filter: "text" },
    { key: "subnet", label: "Subnet", type: "text", mono: true, filter: "text" },
    { key: "range", label: "Range", type: "text", filter: "text" },
    { key: "site", label: "Site", type: "text", filter: "text" },
    { key: "starts", label: "Starts (UTC)", type: "text" },
    { key: "ends", label: "Ends (UTC)", type: "text" },
    { key: "issues", label: "Findings", type: "text", filter: "text" },
    { key: "server", label: "Server", type: "text", filter: "text" },
    { key: "clientId", label: "Client id", type: "text", mono: true, inGrid: false },
    { key: "source", label: "Source", type: "text", filter: "text", inGrid: false }
  ],
  titleOf: r => `${String(r.ip ?? "")} ${String(r.hostname ?? "")}`.trim(),
  blank: () => ({})
};
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

interface Common { api: ApiClient; customerId: string | undefined; onRecordTitle(t: string | undefined): void; onDirtyChange(d: boolean): void }

export function Leases({ api, customerId, onRecordTitle, onDirtyChange }: Common) {
  const found = useOpenRequest();
  const [q, setQ] = useState(found?.entity === "leases" ? found.label : "");
  const [state, setState] = useState("");
  const [applied, setApplied] = useState({ q, state: "" });
  useEffect(() => { const t = setTimeout(() => setApplied({ q, state }), 400); return () => clearTimeout(t); }, [q, state]);
  const params = new URLSearchParams({ limit: "5000", ...(applied.q ? { q: applied.q } : {}), ...(applied.state ? { state: applied.state } : {}) });
  const { data, error, loading } = useLoad<{ items: ApiLease[]; total: number }>(api, customerId ? `/customers/${customerId}/dhcp/leases?${params.toString()}` : undefined);
  const rows = useMemo<Row[]>(() => (data?.items ?? []).map(l => ({
    id: l.id, ip: l.ip, state: cap(l.state), mac: l.mac ?? undefined, hostname: l.hostname ?? undefined, subnet: l.subnet ?? undefined, range: l.range ?? undefined, site: l.site ?? undefined,
    starts: when(l.starts), ends: when(l.ends), issues: (l.codes ?? []).map(c => FINDING_LABELS[c] ?? c).join("; ") || undefined, server: l.server ?? undefined, clientId: l.clientId ?? undefined, source: l.source
  })), [data]);
  return (
    <>
      {error && <p className="notice error-note">{error}</p>}
      <div className="server-search">
        <label>Search all leases <input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="Address prefix, host name or MAC" /></label>
        <label>State <select value={state} onChange={e => setState(e.target.value)}><option value="">Any</option>{["active", "expired", "free", "backup", "declined", "abandoned"].map(s => <option key={s} value={s}>{cap(s)}</option>)}</select></label>
        {data && <span className="muted small">{fmt(data.total)} lease{data.total === 1 ? "" : "s"}{data.total > rows.length ? `, showing the first ${fmt(rows.length)}` : ""}</span>}
      </div>
      <CrudPage entity={leaseEntity} rows={rows} setRows={() => undefined} roleCanEdit={false} title="DHCP leases" loading={loading}
        description="Leases from every DHCP server of this company, with the subnet, range and site each one belongs to. A lease for another MAC on a reserved address is flagged."
        onRecordTitle={onRecordTitle} onDirtyChange={onDirtyChange} />
    </>
  );
}

/* ---------- DHCP options (M06.3) ---------- */
interface ApiOption { id: string; level: string; target: string | null; server: string | null; vendorClass: string | null; userClass: string | null; code: number; name: string | null; value: string; source: string;
  subnet: string | null; site: string | null; codes: string[] | null }
const optionEntity: EntityDef = {
  id: "dhcp-options", singular: "DHCP option", plural: "DHCP options", readOnly: true, readOnlyReason: "Imported from the customer's DHCP servers. SyNECC v1 never writes back.",
  fields: [
    { key: "level", label: "Level", type: "select", options: ["Server", "Class", "Network", "Range", "Fixed"], filter: "select" },
    { key: "target", label: "Set on", type: "text", mono: true, filter: "text" },
    { key: "code", label: "Option", type: "number", filter: "range" },
    { key: "name", label: "Name", type: "text", filter: "text" },
    { key: "value", label: "Value", type: "text", mono: true, filter: "text" },
    { key: "vendorClass", label: "Vendor class", type: "text", filter: "text" },
    { key: "userClass", label: "User class", type: "text", filter: "text", inGrid: false },
    { key: "site", label: "Site", type: "text", filter: "text" },
    { key: "issues", label: "Findings", type: "text", filter: "text" },
    { key: "server", label: "Server", type: "text", filter: "text" },
    { key: "source", label: "Source", type: "text", filter: "text", inGrid: false }
  ],
  titleOf: r => `Option ${String(r.code ?? "")} on ${String(r.target ?? "")}`,
  blank: () => ({})
};

export function DhcpOptions({ api, customerId, onRecordTitle, onDirtyChange }: Common) {
  const { data, error, loading } = useLoad<{ items: ApiOption[] }>(api, customerId ? `/customers/${customerId}/dhcp/options` : undefined);
  const rows = useMemo<Row[]>(() => (data?.items ?? []).map(o => ({
    id: o.id, level: cap(o.level), target: o.target ?? o.subnet ?? undefined, code: o.code, name: o.name ?? undefined, value: o.value, vendorClass: o.vendorClass ?? undefined,
    userClass: o.userClass ?? undefined, site: o.site ?? undefined, issues: (o.codes ?? []).map(c => FINDING_LABELS[c] ?? c).join("; ") || undefined, server: o.server ?? undefined, source: o.source
  })), [data]);
  return (
    <>
      {error && <p className="notice error-note">{error}</p>}
      <CrudPage entity={optionEntity} rows={rows} setRows={() => undefined} roleCanEdit={false} title="DHCP options" loading={loading}
        description="Every DHCP option with the level it is set on (server, client class, network, range or fixed address), its code, name and value, vendor or user class, and the site. Option 3 pointing outside its subnet is flagged."
        onRecordTitle={onRecordTitle} onDirtyChange={onDirtyChange} />
    </>
  );
}

/* ---------- Location attribute names (administration) ---------- */
interface ApiAttr { id: string; customerId: string | null; customerName: string | null; attribute: string; level: string; priority: number }
const LEVEL_LABEL: Record<string, string> = { region: "Region", country: "Country", state: "State or province", city: "City", site: "Site", building: "Building", address: "Address" };
const ALL = "All companies (default)";

export function LocationAttributes({ api, isAdmin, customers, onRecordTitle, onDirtyChange }: {
  api: ApiClient; isAdmin: boolean; customers: { id: string; name: string }[]; onRecordTitle(t: string | undefined): void; onDirtyChange(d: boolean): void;
}) {
  const [items, setItems] = useState<ApiAttr[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | undefined>();
  const load = useCallback(async () => {
    setLoading(true);
    try { setItems((await api.get<{ items: ApiAttr[] }>("/location-attributes")).items); setError(undefined); }
    catch (e) { setError(e instanceof Error ? e.message : "Could not load"); } finally { setLoading(false); }
  }, [api]);
  useEffect(() => { void load(); }, [load]);
  const entity = useMemo<EntityDef>(() => ({
    id: "location-attributes", singular: "attribute name", plural: "attribute names",
    fields: [
      { key: "attribute", label: "Attribute name on the platform", type: "text", required: true, mono: true, filter: "text", help: "Exactly as the platform calls it, for example an Infoblox extensible attribute (Site), a Universal DDI tag (site_code) or a Microsoft IPAM custom field. Upper and lower case do not matter." },
      { key: "level", label: "Location level", type: "select", options: Object.values(LEVEL_LABEL), required: true, filter: "select" },
      { key: "customer", label: "Applies to", type: "select", options: [ALL, ...customers.map(c => c.name)], required: true, filter: "select", help: "A company's own names replace a default with the same name for that company." },
      { key: "priority", label: "Priority", type: "number", required: true, filter: "range", help: "0 to 1000. When two names give the same level, the lower number wins." }
    ],
    titleOf: r => String(r.attribute ?? "") || "New attribute name",
    impactOf: rows => `${rows.map(r => String(r.attribute)).join(", ")} will no longer be read as a location. Sites change at the next import of each company.`,
    blank: () => ({ attribute: "", level: LEVEL_LABEL.site, customer: ALL, priority: 100 })
  }), [customers]);
  const rows = useMemo<Row[]>(() => items.map(a => ({ id: a.id, attribute: a.attribute, level: LEVEL_LABEL[a.level] ?? a.level, customer: a.customerName ?? ALL, priority: a.priority })), [items]);
  const toBody = (v: Values) => ({
    attribute: String(v.attribute ?? "").trim(), level: Object.entries(LEVEL_LABEL).find(([, l]) => l === v.level)?.[0] ?? "site",
    customerId: v.customer === ALL ? null : customers.find(c => c.name === v.customer)?.id ?? null, priority: Number(v.priority) || 100
  });
  const asRow = (a: ApiAttr): Row => ({ id: a.id, attribute: a.attribute, level: LEVEL_LABEL[a.level] ?? a.level, customer: a.customerName ?? ALL, priority: a.priority });
  const ops: CrudOps = {
    create: async v => { const a = await api.post<ApiAttr>("/location-attributes", toBody(v)); await load(); return asRow(a); },
    update: async (id, v) => { const a = await api.put<ApiAttr>(`/location-attributes/${id}`, toBody(v)); await load(); return asRow(a); },
    remove: async ids => { for (const id of ids) await api.del(`/location-attributes/${id}`); await load(); }
  };
  return (
    <>
      {error && <p className="notice error-note">{error}</p>}
      <CrudPage entity={entity} rows={rows} setRows={() => undefined} roleCanEdit={isAdmin} title="Location attributes" loading={loading} ops={ops}
        description="Which attribute names carry location in each company's platforms. After every import SyNECC reads these names on networks, containers and devices, builds the Region > Country > State > City > Site tree and ties every network, VLAN, DHCP range, option, lease, device and interface to its site. Changes apply at each company's next import."
        onRecordTitle={onRecordTitle} onDirtyChange={onDirtyChange} />
    </>
  );
}

/* ---------- Location and attributes section of the subnet and device drawers ---------- */
export function LocationSection({ row }: { row: Row }) {
  let attrs: Record<string, string> = {};
  try { attrs = JSON.parse(String(row.attrs ?? "{}")) as Record<string, string>; } catch { /* not JSON */ }
  let loc: Record<string, string> = {};
  try { loc = JSON.parse(String(row.loc ?? "{}")) as Record<string, string>; } catch { /* not JSON */ }
  const entries = Object.entries(attrs).sort(([a], [b]) => a.localeCompare(b));
  return (
    <section className="endpoints">
      <header><h3>Location and attributes</h3></header>
      <dl className="loc-path">
        {(["region", "country", "state", "city", "site", "building", "address"] as const).map(k => (
          <div key={k}><dt>{LEVEL_LABEL[k]}</dt><dd>{loc[k] ?? <span className="muted">not set</span>}</dd></div>
        ))}
      </dl>
      <p className="muted small">Levels not set on this object come from the closest container above it (networks) or from the management subnet (devices).</p>
      {entries.length ? (
        <table className="dgrid ep"><thead><tr><th>Attribute on the platform</th><th>Value</th></tr></thead>
          <tbody>{entries.map(([k, v]) => <tr key={k}><td className="mono">{k}</td><td>{v}</td></tr>)}</tbody></table>
      ) : <p className="muted small">The platform sent no attributes for this object.</p>}
    </section>
  );
}
