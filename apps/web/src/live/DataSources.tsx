/**
 * Data sources hub (catalogue M19.1): for the company in the top bar, every connector with its health, the freshness
 * of each source and the latest imports, with shortcuts to manage connectors and to the import history.
 * Read-only towards the platforms; Test and Run now only read.
 */
import { useCallback, useEffect, useState } from "react";
import { Database, Play, Plug, RefreshCw, Settings2 } from "lucide-react";
import type { ApiClient } from "./api";

interface ApiConnector { id: string; customerId: string; name: string; kind: string; enabled: boolean; intervalMinutes: number; nextRunAt: string; lastRunAt: string | null; lastStatus: string; lastMessage: string | null }
interface ApiRun { id: string; source: string; platform: string; status: string; mode: string; startedAt: string; finishedAt: string | null; message: string | null; connector: string | null;
  counts: Record<string, { created: number; updated: number; deleted: number } | number> }

const KIND: Record<string, string> = { "infoblox-wapi": "Infoblox NIOS (WAPI)", "infoblox-uddi": "Infoblox Universal DDI", "microsoft-collector": "Microsoft DHCP/DNS/IPAM", "cmdb-csv": "CMDB (CSV drop folder)", "servicenow-cmdb": "ServiceNow CMDB" };
const when = (v: string | null | undefined) => (v ? v.replace("T", " ").slice(0, 16) + " UTC" : "never");
const ago = (iso: string | null | undefined) => {
  if (!iso) return undefined;
  const h = (Date.now() - Date.parse(iso)) / 3600000;
  return h < 1 ? `${Math.max(1, Math.round(h * 60))} min ago` : h < 48 ? `${Math.round(h)} h ago` : `${Math.round(h / 24)} days ago`;
};
const changed = (r: ApiRun): number => Object.values(r.counts).reduce<number>((n, c) => n + (typeof c === "object" && c ? c.created + c.updated + c.deleted : 0), 0);

export function DataSources({ api, customerId, customerName, isAdmin, onOpen }: { api: ApiClient; customerId: string | undefined; customerName: string; isAdmin: boolean; onOpen(screen: string): void }) {
  const [connectors, setConnectors] = useState<ApiConnector[]>([]);
  const [runs, setRuns] = useState<ApiRun[]>([]);
  const [error, setError] = useState<string | undefined>();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | undefined>();
  const [busy, setBusy] = useState<string | undefined>();
  const load = useCallback(async () => {
    if (!customerId) return;
    try {
      const [c, r] = await Promise.all([api.get<{ items: ApiConnector[] }>("/connectors"), api.get<{ items: ApiRun[] }>(`/customers/${customerId}/imports`)]);
      setConnectors(c.items.filter(x => x.customerId === customerId));
      setRuns(r.items);
      setError(undefined);
    } catch (e) { setError(e instanceof Error ? e.message : "Could not load the data sources"); }
  }, [api, customerId]);
  useEffect(() => { void load(); const t = setInterval(() => void load(), 30000); return () => clearInterval(t); }, [load]);

  const act = async (id: string, what: "test" | "run") => {
    setBusy(id + what); setMsg(undefined);
    try { const r = await api.post<{ ok?: boolean; message: string }>(`/connectors/${id}/${what}`, {}); setMsg({ ok: r.ok !== false, text: r.message }); await load(); }
    catch (e) { setMsg({ ok: false, text: e instanceof Error ? e.message : "Failed" }); } finally { setBusy(undefined); }
  };

  // Freshness per source: the latest finished run of each source.
  const latest = new Map<string, ApiRun>();
  for (const r of runs) if (r.finishedAt && !latest.has(r.source)) latest.set(r.source, r);
  const stale = [...latest.values()].filter(r => Date.now() - Date.parse(r.finishedAt!) > 48 * 3600000);
  const failed = connectors.filter(c => c.lastStatus === "failed");

  return (
    <section className="page">
      <h1>Data sources</h1>
      <p className="lead">Where {customerName}'s data comes from: the read-only connectors to each platform, how fresh every source is, and what the latest imports changed. Connectors are managed under Administration &gt; Integration &gt; Connectors.</p>
      {error && <p className="notice error-note">{error}</p>}
      {msg && <p className={`notice ${msg.ok ? "" : "error-note"}`}>{msg.text}</p>}
      <div className="kpis" data-tour="sources-kpis">
        <div className="kpi"><span>{connectors.length}</span>Connectors ({connectors.filter(c => c.enabled).length} enabled)</div>
        <div className={`kpi ${failed.length ? "sev-critical" : ""}`}><span>{failed.length}</span>Failed on the last run</div>
        <div className="kpi"><span>{latest.size}</span>Sources with data</div>
        <div className={`kpi ${stale.length ? "sev-warning" : ""}`}><span>{stale.length}</span>Sources older than 48 hours</div>
      </div>
      <div className="row-actions" data-tour="sources-actions">
        <button className="btn primary" onClick={() => onOpen("connectors")}><Settings2 size={16} /> {isAdmin ? "Add or manage connectors" : "View connectors"}</button>
        <button className="btn neutral" onClick={() => onOpen("imports")}><Database size={16} /> Imports and changes</button>
        <button className="btn neutral" onClick={() => void load()}><RefreshCw size={16} /> Refresh</button>
      </div>

      <h2>Connectors</h2>
      {!connectors.length ? (
        <div className="card empty-state">
          <Plug size={28} aria-hidden="true" />
          <p><b>No connector for {customerName} yet.</b> {isAdmin ? "Add one for each platform (Infoblox NIOS, Infoblox Universal DDI, Microsoft through the collector, or a CMDB) with a read-only account." : "A platform administrator adds them."}</p>
          {latest.size > 0 && <p className="muted small">This company's data was loaded by other means (demo data or an operator import); see the sources below.</p>}
        </div>
      ) : (
        <div className="source-grid">
          {connectors.map(c => (
            <article key={c.id} className={`card source ${c.lastStatus}`}>
              <header><strong>{c.name}</strong><span className={`pill ${c.lastStatus === "succeeded" ? "good" : c.lastStatus === "failed" ? "crit" : "warn"}`}>{c.enabled ? (c.lastStatus === "never" ? "never run" : c.lastStatus) : "disabled"}</span></header>
              <p className="muted small">{KIND[c.kind] ?? c.kind} · every {c.intervalMinutes >= 1440 ? `${Math.round(c.intervalMinutes / 1440)} day(s)` : `${c.intervalMinutes} min`}</p>
              <p className="small">Last run: {when(c.lastRunAt)}{c.lastRunAt ? ` (${ago(c.lastRunAt)})` : ""}<br />Next run: {when(c.nextRunAt)}</p>
              {c.lastMessage && <p className={`small ${c.lastStatus === "failed" ? "ferr" : "muted"}`}>{c.lastMessage}</p>}
              {isAdmin && (
                <div className="row-actions">
                  <button className="btn neutral sm" disabled={!!busy} onClick={() => void act(c.id, "test")}>Test connection</button>
                  <button className="btn secondary sm" disabled={!!busy} onClick={() => void act(c.id, "run")}><Play size={14} /> Run now</button>
                </div>
              )}
            </article>
          ))}
        </div>
      )}

      <h2 data-tour="sources-freshness">Sources and freshness</h2>
      <table className="dgrid compact-table">
        <thead><tr><th>Source</th><th>Platform</th><th>Last import</th><th>Result</th><th>Changes</th><th>Note</th></tr></thead>
        <tbody>
          {[...latest.values()].map(r => {
            const old = Date.now() - Date.parse(r.finishedAt!) > 48 * 3600000;
            return (
              <tr key={r.source}><td className="mono">{r.source}</td><td>{r.platform}</td>
                <td><span className={`pill ${old ? "warn" : "good"}`}>{ago(r.finishedAt)}</span></td>
                <td>{r.mode === "incremental" ? "Incremental, " : ""}{r.status}</td><td>{changed(r)}</td><td className="small muted">{r.message}</td></tr>
            );
          })}
          {!latest.size && <tr><td colSpan={6} className="empty">No import yet for this company.</td></tr>}
        </tbody>
      </table>
    </section>
  );
}
