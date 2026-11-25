/** Alert inbox (M14.2) and alert rules (M14.1). */
import { useCallback, useEffect, useMemo, useState } from "react";
import { CrudPage, type CrudOps } from "../crud/CrudPage";
import type { Values } from "../engine/form";
import type { EntityDef, Row } from "../engine/types";
import type { ApiClient } from "./api";

interface ApiAlert { id: string; severity: string; title: string; detail: string; status: string; objectType: string | null; firstSeen: string; lastSeen: string;
  acknowledgedAt: string | null; acknowledgedBy: string | null; resolvedAt: string | null; autoResolved: boolean; comment: string | null; ruleName: string | null }

const when = (iso: string | null) => (iso ? iso.replace("T", " ").slice(0, 16) : undefined);
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

const alertEntity: EntityDef = {
  id: "alerts", singular: "alert", plural: "alerts", readOnly: true,
  readOnlyReason: "Alerts are opened and closed by SyNECC's rules. Acknowledge or resolve them below.",
  fields: [
    { key: "health", label: "Severity", type: "select", options: ["Critical", "Warning", "Info"], filter: "select" },
    { key: "status", label: "Status", type: "select", options: ["Open", "Acknowledged", "Resolved"], filter: "select" },
    { key: "title", label: "Alert", type: "text", filter: "text" },
    { key: "detail", label: "Detail", type: "text", filter: "text" },
    { key: "rule", label: "Rule", type: "text", filter: "text" },
    { key: "firstSeen", label: "First seen (UTC)", type: "text", mono: true, filter: "text" },
    { key: "lastSeen", label: "Last seen (UTC)", type: "text", mono: true, filter: "text", inGrid: false },
    { key: "owner", label: "Acknowledged by", type: "text", filter: "text" },
    { key: "comment", label: "Comment", type: "text", filter: "text", inGrid: false }
  ],
  titleOf: r => String(r.title ?? ""),
  blank: () => ({})
};

function AlertActions({ api, row, onChanged }: { api: ApiClient; row: Row; onChanged(): void }) {
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>();
  const act = async (status: "acknowledged" | "resolved" | "open") => {
    setBusy(true); setError(undefined);
    try { await api.post(`/alerts/${row.id}`, { status, comment }); setComment(""); onChanged(); }
    catch (e) { setError(e instanceof Error ? e.message : "Failed"); } finally { setBusy(false); }
  };
  const status = String(row.status ?? "");
  return (
    <section className="connector-actions">
      <h3>Handle this alert</h3>
      <textarea id={`alert-comment-${row.id}`} rows={2} value={comment} onChange={e => setComment(e.target.value)} placeholder="Comment (optional), for example: ticket INC-1234 opened" />
      <div className="row">
        {status === "Open" && <button type="button" className="btn secondary sm" disabled={busy} onClick={() => void act("acknowledged")}>Acknowledge</button>}
        {status !== "Resolved" && <button type="button" className="btn primary sm" disabled={busy} onClick={() => void act("resolved")}>Resolve</button>}
        {status === "Resolved" && <button type="button" className="btn neutral sm" disabled={busy} onClick={() => void act("open")}>Reopen</button>}
      </div>
      {error && <p className="ferr">{error}</p>}
      <p className="muted small">If the condition is still true when the rules run again, a resolved alert opens again as a new alert.</p>
    </section>
  );
}

export function AlertInbox({ api, customerId, onRecordTitle, onDirtyChange, onChanged }: { api: ApiClient; customerId: string | undefined; onRecordTitle(t: string | undefined): void; onDirtyChange(d: boolean): void; onChanged?(): void }) {
  const [scope, setScope] = useState<"active" | "all">("active");
  const [items, setItems] = useState<ApiAlert[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | undefined>();
  const load = useCallback(async () => {
    if (!customerId) return;
    setLoading(true);
    try { setItems((await api.get<{ items: ApiAlert[] }>(`/customers/${customerId}/alerts?status=${scope}`)).items); setError(undefined); }
    catch (e) { setError(e instanceof Error ? e.message : "Could not load alerts"); } finally { setLoading(false); }
  }, [api, customerId, scope]);
  useEffect(() => { void load(); }, [load]);
  const rows = useMemo<Row[]>(() => items.map(a => ({
    id: a.id, health: cap(a.severity), status: cap(a.status), title: a.title, detail: a.detail, rule: a.ruleName ?? undefined, firstSeen: when(a.firstSeen), lastSeen: when(a.lastSeen),
    owner: a.acknowledgedBy ?? (a.autoResolved ? "Resolved automatically" : undefined), comment: a.comment ?? undefined
  })), [items]);
  const counts = { open: items.filter(a => a.status === "open").length, critical: items.filter(a => a.status === "open" && a.severity === "critical").length, ack: items.filter(a => a.status === "acknowledged").length };
  return (
    <>
      {error && <p className="notice error-note">{error}</p>}
      <div className="kpis">
        <div className="kpi sev-critical"><span>{counts.critical}</span>Critical open</div>
        <div className="kpi sev-warning"><span>{counts.open}</span>Open</div>
        <div className="kpi sev-info"><span>{counts.ack}</span>Acknowledged</div>
        <label className="kpi">Show<select id="alert-scope" value={scope} onChange={e => setScope(e.target.value as "active" | "all")}><option value="active">Open and acknowledged</option><option value="all">All, including resolved</option></select></label>
      </div>
      <CrudPage entity={alertEntity} rows={rows} setRows={() => undefined} roleCanEdit={false} title="Alert inbox" loading={loading}
        description="Alerts raised by SyNECC's rules for this company: full subnets, critical findings, failed connectors and stale data. Open one to acknowledge or resolve it."
        onRecordTitle={onRecordTitle} onDirtyChange={onDirtyChange}
        extra={row => <AlertActions api={api} row={row} onChanged={() => { void load(); onChanged?.(); }} />} />
    </>
  );
}

/* ---------- Alert rules (administrators) ---------- */
interface ApiRule { id: string; customerId: string | null; customerName: string | null; name: string; kind: string; params: { threshold?: number; codes?: string[]; hours?: number }; severity: string; enabled: boolean }
const KIND: Record<string, string> = { subnet_utilisation: "Subnet utilisation", finding: "Findings", connector_failure: "Connector failure", stale_data: "Stale data" };
const ALL = "Every company";

export function AlertRules({ api, isAdmin, customers, onRecordTitle, onDirtyChange }: { api: ApiClient; isAdmin: boolean; customers: { id: string; name: string }[]; onRecordTitle(t: string | undefined): void; onDirtyChange(d: boolean): void }) {
  const [items, setItems] = useState<ApiRule[]>([]);
  const [loading, setLoading] = useState(true);
  const load = useCallback(async () => { setLoading(true); try { setItems((await api.get<{ items: ApiRule[] }>("/alert-rules")).items); } finally { setLoading(false); } }, [api]);
  useEffect(() => { void load(); }, [load]);
  const entity = useMemo<EntityDef>(() => ({
    id: "alert-rules", singular: "alert rule", plural: "alert rules",
    fields: [
      { key: "name", label: "Name", type: "text", required: true, filter: "text" },
      { key: "customer", label: "Applies to", type: "select", options: [ALL, ...customers.map(c => c.name)], required: true, filter: "select" },
      { key: "kind", label: "Condition", type: "select", options: Object.values(KIND), required: true, filter: "select" },
      { key: "threshold", label: "Threshold (%)", type: "number", help: "Subnet utilisation only: alert at or above this percentage." },
      { key: "codes", label: "Finding checks", type: "text", help: "Findings only, comma-separated, for example IP_CONFLICT, LICENCE_EXPIRED, DEVICE_DOWN." },
      { key: "hours", label: "Maximum age (hours)", type: "number", help: "Stale data only." },
      { key: "severity", label: "Severity", type: "select", options: ["Critical", "Warning", "Info"], required: true, filter: "select" },
      { key: "enabled", label: "Enabled", type: "select", options: ["Yes", "No"], required: true, filter: "select" }
    ],
    titleOf: r => String(r.name ?? "") || "New alert rule",
    impactOf: rows => `${rows.length} rule(s) will stop raising alerts. Open alerts from them resolve at the next evaluation.`,
    blank: () => ({ name: "", customer: ALL, kind: KIND.subnet_utilisation, threshold: 85, codes: "", hours: 48, severity: "Warning", enabled: "Yes" })
  }), [customers]);
  const rows = useMemo<Row[]>(() => items.map(r => ({
    id: r.id, name: r.name, customer: r.customerName ?? ALL, kind: KIND[r.kind] ?? r.kind, threshold: r.params.threshold, codes: (r.params.codes ?? []).join(", ") || undefined,
    hours: r.params.hours, severity: cap(r.severity), enabled: r.enabled ? "Yes" : "No"
  })), [items]);
  const toBody = (v: Values) => {
    const kind = Object.entries(KIND).find(([, l]) => l === v.kind)?.[0] ?? "subnet_utilisation";
    const params: Record<string, unknown> = {};
    if (kind === "subnet_utilisation") params.threshold = Number(v.threshold) || 90;
    if (kind === "finding") params.codes = String(v.codes ?? "").toUpperCase().split(/[\s,;]+/).filter(Boolean);
    if (kind === "stale_data") params.hours = Number(v.hours) || 48;
    return { customerId: customers.find(c => c.name === v.customer)?.id ?? null, name: String(v.name ?? "").trim(), kind, params, severity: String(v.severity ?? "Warning").toLowerCase(), enabled: v.enabled !== "No" };
  };
  const ops: CrudOps = {
    create: async v => { const r = await api.post<{ id: string }>("/alert-rules", toBody(v)); await load(); return { id: r.id, name: String(v.name ?? "") }; },
    update: async (id, v) => { await api.put(`/alert-rules/${id}`, toBody(v)); await load(); return { id, name: String(v.name ?? "") }; },
    remove: async ids => { for (const id of ids) await api.del(`/alert-rules/${id}`); await load(); }
  };
  return (
    <CrudPage entity={entity} rows={rows} setRows={() => undefined} roleCanEdit={isAdmin} title="Alert rules" loading={loading} ops={ops}
      description="Conditions that raise alerts, for every company or one company. The worker evaluates them after each import and every 15 minutes."
      onRecordTitle={onRecordTitle} onDirtyChange={onDirtyChange} />
  );
}
