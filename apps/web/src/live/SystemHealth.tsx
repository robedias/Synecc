/**
 * System health and defaults (catalogue M19.3, M19.2) and device licences and software lifecycle (M19.5).
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { RefreshCw } from "lucide-react";
import { useToast } from "../shell/common";
import type { ApiClient } from "./api";

type H = Record<string, Record<string, unknown> | null>;
interface Setting { key: string; value: number; label: string; min: number; max: number; unit: string; updatedAt: string }
const fmt = (n: unknown) => Number(n ?? 0).toLocaleString("en-GB");
const ago = (iso: unknown) => {
  if (typeof iso !== "string") return "never";
  const m = (Date.now() - Date.parse(iso)) / 60000;
  return m < 2 ? "just now" : m < 120 ? `${Math.round(m)} min ago` : m < 2880 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`;
};

export function SystemHealth({ api, isAdmin }: { api: ApiClient; isAdmin: boolean }) {
  const [health, setHealth] = useState<H | undefined>();
  const [settings, setSettings] = useState<Setting[]>([]);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | undefined>();
  const toast = useToast();
  const load = useCallback(async () => {
    try {
      const [h, s] = await Promise.all([isAdmin ? api.get<H>("/admin/health") : Promise.resolve(undefined), api.get<{ items: Setting[] }>("/settings")]);
      setHealth(h); setSettings(s.items); setDraft({}); setError(undefined);
    } catch (e) { setError(e instanceof Error ? e.message : "Could not load"); }
  }, [api, isAdmin]);
  useEffect(() => { void load(); }, [load]);
  const save = async (s: Setting) => {
    try { await api.put(`/settings/${s.key}`, { value: Number(draft[s.key]) }); toast(`${s.label}: saved.`); await load(); }
    catch (e) { toast(e instanceof Error ? e.message : "Could not save", "crit"); }
  };
  const worker = health?.worker as { at?: string } | null | undefined;
  const workerAge = worker?.at ? (Date.now() - Date.parse(worker.at)) / 60000 : Infinity;
  const c = (health?.connectors ?? {}) as Record<string, number>;
  const i = (health?.imports ?? {}) as Record<string, number | string>;
  const db = (health?.database ?? {}) as Record<string, string | number>;
  const mig = (health?.migrations ?? {}) as Record<string, string | number>;
  const apiInfo = (health?.api ?? {}) as Record<string, string | number>;
  const ret = health?.retention as { at?: string; removed?: Record<string, number> } | null | undefined;
  return (
    <section className="page">
      <h1>System health and defaults</h1>
      <p className="lead">Is SyNECC working: database, worker, connectors and imports at a glance, and the defaults and retention rules that apply to every company.</p>
      {error && <p className="notice error-note">{error}</p>}
      {isAdmin ? health && (
        <>
          <div className="row-actions"><button className="btn neutral sm" onClick={() => void load()}><RefreshCw size={14} /> Refresh</button></div>
          <div className="kpis">
            <div className={`kpi ${workerAge > 5 ? "sev-critical" : ""}`}><span>{workerAge === Infinity ? "never" : ago(worker?.at)}</span>Worker last seen{workerAge > 5 ? " (is pnpm run worker running?)" : ""}</div>
            <div className={`kpi ${c.failed ? "sev-critical" : ""}`}><span>{fmt(c.failed)}</span>Connectors failed ({fmt(c.enabled)} enabled)</div>
            <div className={`kpi ${c.overdue ? "sev-warning" : ""}`}><span>{fmt(c.overdue)}</span>Connectors overdue</div>
            <div className={`kpi ${Number(i.failed24h) ? "sev-critical" : Number(i.partial24h) ? "sev-warning" : ""}`}><span>{fmt(i.last24h)}</span>Imports in 24 h ({fmt(i.failed24h)} failed, {fmt(i.partial24h)} partial)</div>
            <div className="kpi"><span>{ago(i.last)}</span>Last import finished</div>
            <div className="kpi"><span>{(Number(db.sizeBytes) / 1048576).toFixed(0)} MB</span>Database (PostgreSQL {String(db.version ?? "")})</div>
          </div>
          <table className="dgrid compact-table">
            <tbody>
              <tr><th>Schema</th><td>{fmt(mig.count)} migrations, last {String(mig.last ?? "")} ({ago(mig.lastAt)})</td></tr>
              <tr><th>API</th><td>up {Math.round(Number(apiInfo.uptimeSeconds) / 60)} min · database round trip {String(apiInfo.dbRoundTripMs)} ms · Node {String(apiInfo.node)} · environment {String(apiInfo.environment)}</td></tr>
              <tr><th>Retention</th><td>{ret?.at ? `last applied ${ago(ret.at)}: ${Object.entries(ret.removed ?? {}).map(([k, v]) => `${k} ${fmt(v)}`).join(", ")} rows removed` : "not applied yet (the worker applies it once a day)"}</td></tr>
              <tr><th>Alerts</th><td>{fmt((health.alerts as Record<string, number>)?.open)} open</td></tr>
              <tr><th>People</th><td>{fmt((health.people as Record<string, number>)?.active)} active, {fmt((health.people as Record<string, number>)?.admins)} platform administrators</td></tr>
            </tbody>
          </table>
        </>
      ) : <p className="notice">System health is shown to platform administrators.</p>}
      <h2>Defaults and retention</h2>
      <table className="dgrid compact-table">
        <thead><tr><th>Setting</th><th>Value</th><th>Allowed</th>{isAdmin && <th />}</tr></thead>
        <tbody>
          {settings.map(s => (
            <tr key={s.key}>
              <td>{s.label}</td>
              <td>{isAdmin ? <input type="number" min={s.min} max={s.max} value={draft[s.key] ?? String(s.value)} onChange={e => setDraft({ ...draft, [s.key]: e.target.value })} style={{ width: 110 }} /> : s.value} {s.unit}</td>
              <td className="small muted">{s.min} to {s.max} {s.unit}</td>
              {isAdmin && <td><button className="btn neutral sm" disabled={draft[s.key] === undefined || Number(draft[s.key]) === s.value} onClick={() => void save(s)}>Save</button></td>}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="muted small">The audit trail is never purged by retention. Backups: scripts/backup.ps1 and scripts/restore-check.ps1 (see the administration guide).</p>
    </section>
  );
}

/* ---------- Licences and software lifecycle (M19.5) ---------- */
interface ApiDevice { id: string; hostname: string; vendor: string | null; model: string | null; os: string | null; osVersion: string | null; endOfLife: string | null; licenceExpiry: string | null; status: string; siteName: string | null; site: string | null }

export function Licences({ api, customerId, customerName }: { api: ApiClient; customerId: string | undefined; customerName: string }) {
  const [items, setItems] = useState<ApiDevice[] | undefined>();
  const [error, setError] = useState<string | undefined>();
  useEffect(() => {
    if (!customerId) return;
    api.get<{ items: ApiDevice[] }>(`/customers/${customerId}/devices`).then(r => setItems(r.items), (e: unknown) => setError(e instanceof Error ? e.message : "Could not load"));
  }, [api, customerId]);
  const today = new Date().toISOString().slice(0, 10), soon = new Date(Date.now() + 60 * 86400000).toISOString().slice(0, 10), year = new Date(Date.now() + 365 * 86400000).toISOString().slice(0, 10);
  const models = useMemo(() => {
    const m = new Map<string, { vendor: string; model: string; eol: string | null; count: number; down: number; versions: Map<string, number> }>();
    for (const d of items ?? []) {
      const k = `${d.vendor ?? ""}|${d.model ?? ""}`;
      const e = m.get(k) ?? { vendor: d.vendor ?? "Unknown", model: d.model ?? "Unknown", eol: d.endOfLife, count: 0, down: 0, versions: new Map() };
      e.count++; if (d.status === "down") e.down++;
      const v = [d.os, d.osVersion].filter(Boolean).join(" ") || "unknown";
      e.versions.set(v, (e.versions.get(v) ?? 0) + 1);
      m.set(k, e);
    }
    return [...m.values()].sort((a, b) => (a.eol ?? "9999").localeCompare(b.eol ?? "9999"));
  }, [items]);
  const expiring = (items ?? []).filter(d => d.licenceExpiry && d.licenceExpiry.slice(0, 10) < soon).sort((a, b) => a.licenceExpiry!.localeCompare(b.licenceExpiry!));
  const eolPast = (items ?? []).filter(d => d.endOfLife && d.endOfLife.slice(0, 10) < today).length;
  const eolYear = (items ?? []).filter(d => d.endOfLife && d.endOfLife.slice(0, 10) >= today && d.endOfLife.slice(0, 10) < year).length;
  return (
    <section className="page">
      <h1>Licences and software</h1>
      <p className="lead">{customerName}: every device model with its end of support, the software versions in use, and the licences or support contracts that expire soon. Vulnerability news per version comes with the security feeds (M15).</p>
      {error && <p className="notice error-note">{error}</p>}
      {!items && !error && <p className="muted">Loading…</p>}
      {items && (
        <>
          <div className="kpis">
            <div className="kpi"><span>{fmt(items.length)}</span>Devices</div>
            <div className="kpi"><span>{fmt(models.length)}</span>Models</div>
            <div className={`kpi ${eolPast ? "sev-critical" : ""}`}><span>{fmt(eolPast)}</span>Past end of support</div>
            <div className={`kpi ${eolYear ? "sev-warning" : ""}`}><span>{fmt(eolYear)}</span>End of support within a year</div>
            <div className={`kpi ${expiring.length ? "sev-warning" : ""}`}><span>{fmt(expiring.length)}</span>Licences expired or expiring in 60 days</div>
          </div>
          <h2>Models and software versions</h2>
          <table className="dgrid compact-table">
            <thead><tr><th>Vendor</th><th>Model</th><th>Devices</th><th>End of support</th><th>Software versions in use</th></tr></thead>
            <tbody>{models.map(m => {
              const eol = m.eol?.slice(0, 10);
              return <tr key={m.vendor + m.model}><td>{m.vendor}</td><td>{m.model}</td><td className="num">{fmt(m.count)}{m.down ? ` (${m.down} down)` : ""}</td>
                <td>{eol ? <span className={`pill ${eol < today ? "crit" : eol < year ? "warn" : "good"}`}>{eol}</span> : "unknown"}</td>
                <td className="small">{[...m.versions.entries()].sort((a, b) => b[1] - a[1]).map(([v, n]) => `${v} (${n})`).join(", ")}</td></tr>;
            })}</tbody>
          </table>
          <h2>Licences and support contracts expiring</h2>
          <table className="dgrid compact-table">
            <thead><tr><th>Device</th><th>Model</th><th>Site</th><th>Expiry</th></tr></thead>
            <tbody>{expiring.map(d => <tr key={d.id}><td className="mono">{d.hostname}</td><td>{[d.vendor, d.model].filter(Boolean).join(" ")}</td><td>{d.siteName ?? d.site}</td>
              <td><span className={`pill ${d.licenceExpiry!.slice(0, 10) < today ? "crit" : "warn"}`}>{d.licenceExpiry!.slice(0, 10)}</span></td></tr>)}
              {!expiring.length && <tr><td colSpan={4} className="empty">Nothing expires in the next 60 days.</td></tr>}</tbody>
          </table>
        </>
      )}
    </section>
  );
}
