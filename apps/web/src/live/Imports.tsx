/**
 * Import history and change log (catalogue M04.4) and DHCP/DNS servers with failover (M06.4).
 * Each run shows its mode (full or incremental), outcome (succeeded, or partial when nothing was removed) and how many
 * objects were created, changed, unchanged and removed. Opening a run lists its changes and, for administrators,
 * the rows the platform sent that could not be read.
 */
import { useEffect, useMemo, useState } from "react";
import { CrudPage } from "../crud/CrudPage";
import type { EntityDef, Row } from "../engine/types";
import type { ApiClient } from "./api";

interface Outcome { created: number; updated: number; unchanged: number; deleted: number }
interface ApiRun { id: string; source: string; platform: string; status: string; mode: string; startedAt: string; finishedAt: string | null; counts: Record<string, Outcome | number>;
  message: string | null; watermark: string | null; apiVersion: string | null; connector: string | null }
interface Common { api: ApiClient; customerId: string | undefined; onRecordTitle(t: string | undefined): void; onDirtyChange(d: boolean): void }

const when = (v: string | null | undefined) => (v ? v.replace("T", " ").slice(0, 16) : undefined);
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function useGet<T>(api: ApiClient, path: string | undefined) {
  const [state, setState] = useState<{ data?: T; error?: string; loading: boolean }>({ loading: true });
  useEffect(() => {
    if (!path) { setState({ loading: false }); return; }
    let cancelled = false;
    setState(s => ({ ...s, loading: true }));
    api.get<T>(path).then(data => { if (!cancelled) setState({ data, loading: false }); }, (e: unknown) => { if (!cancelled) setState({ error: e instanceof Error ? e.message : "Could not load", loading: false }); });
    return () => { cancelled = true; };
  }, [api, path]);
  return state;
}

const sum = (counts: ApiRun["counts"], k: keyof Outcome): number => Object.values(counts).reduce<number>((n, c) => n + (typeof c === "object" && c ? c[k] ?? 0 : 0), 0);

const runEntity: EntityDef = {
  id: "imports", singular: "import run", plural: "import runs", readOnly: true, readOnlyReason: "Written by the import job. Runs and changes cannot be edited.",
  fields: [
    { key: "started", label: "Started (UTC)", type: "text", mono: true, filter: "text" },
    { key: "source", label: "Source", type: "text", filter: "text" },
    { key: "connector", label: "Connector", type: "text", filter: "text" },
    { key: "mode", label: "Mode", type: "select", options: ["Full", "Incremental"], filter: "select" },
    { key: "status", label: "Result", type: "select", options: ["Succeeded", "Partial", "Failed", "Running"], filter: "select" },
    { key: "created", label: "New", type: "number", filter: "range" },
    { key: "updated", label: "Changed", type: "number", filter: "range" },
    { key: "deleted", label: "Removed", type: "number", filter: "range" },
    { key: "unchanged", label: "Unchanged", type: "number", filter: "range" },
    { key: "failed", label: "Failed rows", type: "number", filter: "range" },
    { key: "message", label: "Note", type: "text", filter: "text" },
    { key: "watermark", label: "Watermark (UTC)", type: "text", inGrid: false },
    { key: "apiVersion", label: "API version", type: "text", inGrid: false }
  ],
  titleOf: r => `${String(r.source ?? "")} ${String(r.started ?? "")}`,
  blank: () => ({})
};

function RunDetail({ api, customerId, runId, isAdmin }: { api: ApiClient; customerId: string; runId: string; isAdmin: boolean }) {
  const changes = useGet<{ items: { id: string; at: string; objectType: string; naturalKey: string; change: string }[] }>(api, `/customers/${customerId}/changes?runId=${runId}&limit=2000`);
  const errors = useGet<{ items: { id: string; objectType: string; ref: string | null; code: string; message: string; raw: unknown }[] }>(api, isAdmin ? `/customers/${customerId}/imports/${runId}/errors` : undefined);
  return (
    <>
      <section className="endpoints">
        <header><h3>Changes in this run <span className="muted">({changes.data?.items.length ?? 0})</span></h3></header>
        {changes.error && <p className="ferr">{changes.error}</p>}
        <div className="ep-scroll">
          <table className="dgrid ep">
            <thead><tr><th>Change</th><th>Type</th><th>Object</th></tr></thead>
            <tbody>
              {(changes.data?.items ?? []).map(c => <tr key={c.id}><td><span className={`pill ${c.change === "created" ? "good" : c.change === "deleted" ? "crit" : "warn"}`}>{c.change}</span></td><td>{c.objectType}</td><td className="mono">{c.naturalKey.replace(/^\|/, "")}</td></tr>)}
              {!changes.data?.items.length && <tr><td colSpan={3} className="empty">No changes recorded (a source's first import records no creations; modules you are not granted are hidden).</td></tr>}
            </tbody>
          </table>
        </div>
      </section>
      {isAdmin && (
        <section className="endpoints">
          <header><h3>Rows that could not be read <span className="muted">({errors.data?.items.length ?? 0})</span></h3></header>
          <div className="ep-scroll">
            <table className="dgrid ep">
              <thead><tr><th>Object</th><th>Where</th><th>Problem</th><th>Raw payload</th></tr></thead>
              <tbody>
                {(errors.data?.items ?? []).map(e => <tr key={e.id}><td>{e.objectType}</td><td className="mono">{e.ref}</td><td>{e.message}</td><td className="mono small">{e.raw ? JSON.stringify(e.raw).slice(0, 300) : ""}</td></tr>)}
                {!errors.data?.items.length && <tr><td colSpan={4} className="empty">None.</td></tr>}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </>
  );
}

export function Imports({ api, customerId, isAdmin, onRecordTitle, onDirtyChange }: Common & { isAdmin: boolean }) {
  const { data, error, loading } = useGet<{ items: ApiRun[] }>(api, customerId ? `/customers/${customerId}/imports` : undefined);
  const rows = useMemo<Row[]>(() => (data?.items ?? []).map(r => ({
    id: r.id, started: when(r.startedAt), source: r.source, connector: r.connector ?? undefined, mode: cap(r.mode), status: cap(r.status),
    created: sum(r.counts, "created"), updated: sum(r.counts, "updated"), deleted: sum(r.counts, "deleted"), unchanged: sum(r.counts, "unchanged"),
    failed: typeof r.counts.failed === "number" ? r.counts.failed : 0, message: r.message ?? undefined, watermark: when(r.watermark), apiVersion: r.apiVersion ?? undefined
  })), [data]);
  return (
    <>
      {error && <p className="notice error-note">{error}</p>}
      <CrudPage entity={runEntity} rows={rows} setRows={() => undefined} roleCanEdit={false} title="Imports and changes" loading={loading}
        description="Every import of this company: full or incremental, what was new, changed or removed, and why a run was partial (it removes nothing when the fetch stopped early or more than 2% of rows failed). Objects keep their identity from run to run."
        onRecordTitle={onRecordTitle} onDirtyChange={onDirtyChange}
        extra={customerId ? row => <RunDetail api={api} customerId={customerId} runId={row.id} isAdmin={isAdmin} /> : undefined} />
    </>
  );
}

interface ApiServer { id: string; name: string; address: string | null; roles: string[]; version: string | null; failoverName: string | null; failoverPartner: string | null; failoverMode: string | null; failoverState: string | null; source: string; ranges: number; leases: number }
const serverEntity: EntityDef = {
  id: "servers", singular: "server", plural: "servers", readOnly: true, readOnlyReason: "Imported from the customer's platforms. SyNECC v1 never writes back.",
  fields: [
    { key: "name", label: "Server", type: "text", mono: true, filter: "text" },
    { key: "roles", label: "Roles", type: "text", filter: "text" },
    { key: "failover", label: "Failover", type: "text", filter: "text" },
    { key: "partner", label: "Partner", type: "text", mono: true, filter: "text" },
    { key: "mode", label: "Mode", type: "text", filter: "text" },
    { key: "state", label: "State", type: "text", filter: "text" },
    { key: "health", label: "Health", type: "select", options: ["Critical", "OK"], filter: "select" },
    { key: "ranges", label: "DHCP ranges", type: "number", filter: "range" },
    { key: "leases", label: "Active leases", type: "number", filter: "range" },
    { key: "version", label: "Version", type: "text", filter: "text" },
    { key: "source", label: "Source", type: "text", filter: "text" }
  ],
  titleOf: r => String(r.name ?? ""),
  blank: () => ({})
};

export function Servers({ api, customerId, onRecordTitle, onDirtyChange }: Common) {
  const { data, error, loading } = useGet<{ items: ApiServer[] }>(api, customerId ? `/customers/${customerId}/servers` : undefined);
  const rows = useMemo<Row[]>(() => (data?.items ?? []).map(v => ({
    id: v.id, name: v.name, roles: v.roles.map(r => r.toUpperCase()).join(", "), failover: v.failoverName ?? undefined, partner: v.failoverPartner ?? undefined, mode: v.failoverMode ?? undefined,
    state: v.failoverState ?? undefined, health: v.failoverState && !["normal", "ok"].includes(v.failoverState.toLowerCase()) ? "Critical" : "OK",
    ranges: v.ranges, leases: v.leases, version: v.version ?? undefined, source: v.source
  })), [data]);
  return (
    <>
      {error && <p className="notice error-note">{error}</p>}
      <CrudPage entity={serverEntity} rows={rows} setRows={() => undefined} roleCanEdit={false} title="Servers and failover" loading={loading}
        description="DHCP and DNS servers of every platform with their DHCP failover relationship, the ranges they serve and their active leases. A failover that is not in normal state is a critical finding."
        onRecordTitle={onRecordTitle} onDirtyChange={onDirtyChange} />
    </>
  );
}

/** Small trend of IPv4 space in use (daily history, research brief P1.10). */
export function UtilisationTrend({ api, customerId }: { api: ApiClient; customerId: string }) {
  const { data } = useGet<{ items: { day: string; used: number | string; size: number | string }[] }>(api, `/customers/${customerId}/utilisation?days=90`);
  const pts = (data?.items ?? []).map(p => ({ day: p.day, pct: Number(p.size) ? (100 * Number(p.used)) / Number(p.size) : 0 }));
  if (!pts.length) return null;
  const w = 260, h = 56, min = Math.max(0, Math.min(...pts.map(p => p.pct)) - 2), max = Math.min(100, Math.max(...pts.map(p => p.pct)) + 2) || 1;
  const x = (i: number) => (pts.length === 1 ? w / 2 : (i * w) / (pts.length - 1));
  const y = (v: number) => h - ((v - min) / Math.max(1, max - min)) * h;
  return (
    <div className="trend" title="IPv4 space in use, one point per day">
      <svg viewBox={`0 0 ${w} ${h}`} width={w} height={h} role="img" aria-label={`IPv4 in use over ${pts.length} days, now ${pts[pts.length - 1]!.pct.toFixed(1)}%`}>
        <polyline fill="none" stroke="var(--accent)" strokeWidth="2" points={pts.map((p, i) => `${x(i)},${y(p.pct)}`).join(" ")} />
        {pts.length === 1 && <circle cx={x(0)} cy={y(pts[0]!.pct)} r="3" fill="var(--accent)" />}
      </svg>
      <span className="muted small">{pts.length} day{pts.length === 1 ? "" : "s"} of history · {pts[0]!.day} → {pts[pts.length - 1]!.day}</span>
    </div>
  );
}
