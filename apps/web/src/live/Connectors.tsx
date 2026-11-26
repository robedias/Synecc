/**
 * Connectors (catalogue M04.1, M04.5, M04.7): one row per platform source of a company. Administrators add and
 * change them, test the connection and run them now; everyone granted sees their status. Secrets are write-only.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { CrudPage, type CrudOps } from "../crud/CrudPage";
import type { Values } from "../engine/form";
import type { EntityDef, Row } from "../engine/types";
import type { ApiClient } from "./api";

interface ApiConnector { id: string; customerId: string; customerName: string; name: string; kind: string; baseUrl: string | null; username: string | null;
  options: { dropFolder?: string; networkView?: string; dnsView?: string; pageSize?: number }; intervalMinutes: number; enabled: boolean;
  nextRunAt: string; lastRunAt: string | null; lastStatus: string; lastMessage: string | null }

const KIND_LABEL: Record<string, string> = { "infoblox-wapi": "Infoblox NIOS (WAPI)", "infoblox-uddi": "Infoblox Universal DDI (API key)", "microsoft-collector": "Microsoft DHCP/DNS/IPAM (collector)",
  "cmdb-csv": "CMDB (CSV export in a drop folder)", "servicenow-cmdb": "ServiceNow CMDB (Table API)" };
const STATUS_LABEL: Record<string, string> = { never: "Never run", running: "Running", succeeded: "Active", failed: "Failed" };
const when = (iso: string | null) => (iso ? iso.replace("T", " ").slice(0, 16) : undefined);
const s = (v: unknown) => (v === undefined || v === null ? "" : String(v).trim());

function Actions({ api, id, canEdit }: { api: ApiClient; id: string; canEdit: boolean }) {
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | undefined>();
  const [busy, setBusy] = useState(false);
  if (!canEdit) return null;
  const act = async (path: string) => {
    setBusy(true);
    try {
      const r = await api.post<{ ok?: boolean; message: string }>(`/connectors/${id}/${path}`, {});
      setMsg({ ok: r.ok !== false, text: r.message });
    } catch (e) { setMsg({ ok: false, text: e instanceof Error ? e.message : "Failed" }); } finally { setBusy(false); }
  };
  return (
    <section className="connector-actions">
      <h3>Connection</h3>
      <div className="row">
        <button type="button" className="btn neutral sm" disabled={busy} onClick={() => void act("test")}>Test connection</button>
        <button type="button" className="btn secondary sm" disabled={busy} onClick={() => void act("run")}>Run now</button>
        {busy && <span className="muted small">Working…</span>}
      </div>
      {msg && <p className={msg.ok ? "notice" : "notice error-note"}>{msg.text}</p>}
      <p className="muted small">Test makes one read-only call. Run now asks the worker to import within a minute; the platform is never changed.</p>
    </section>
  );
}

export function Connectors({ api, isAdmin, customers, onRecordTitle, onDirtyChange }: {
  api: ApiClient; isAdmin: boolean; customers: { id: string; name: string }[]; onRecordTitle(t: string | undefined): void; onDirtyChange(d: boolean): void;
}) {
  const [items, setItems] = useState<ApiConnector[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | undefined>();
  const load = useCallback(async () => {
    setLoading(true);
    try { setItems((await api.get<{ items: ApiConnector[] }>("/connectors")).items); setError(undefined); }
    catch (e) { setError(e instanceof Error ? e.message : "Could not load connectors"); } finally { setLoading(false); }
  }, [api]);
  useEffect(() => { void load(); }, [load]);
  // Status changes when the worker runs: refresh every 30 s while the screen is open.
  useEffect(() => { const t = setInterval(() => void load(), 30000); return () => clearInterval(t); }, [load]);

  const entity = useMemo<EntityDef>(() => ({
    id: "connectors", singular: "connector", plural: "connectors", statusField: undefined,
    fields: [
      { key: "name", label: "Name", type: "text", required: true, filter: "text" },
      { key: "customer", label: "Company", type: "select", options: customers.map(c => c.name), required: true, filter: "select" },
      { key: "kind", label: "Platform", type: "select", options: Object.values(KIND_LABEL), required: true, filter: "select" },
      { key: "status", label: "Status", type: "select", options: Object.values(STATUS_LABEL), filter: "select", readOnly: true },
      { key: "lastRun", label: "Last run (UTC)", type: "text", filter: "text", readOnly: true },
      { key: "message", label: "Last result", type: "text", filter: "text", readOnly: true },
      { key: "baseUrl", label: "URL", type: "text", mono: true, inGrid: false, help: "Infoblox NIOS: https://<grid master>. Universal DDI: https://csp.infoblox.com (or your regional portal). ServiceNow: https://<instance>.service-now.com." },
      { key: "username", label: "User name", type: "text", inGrid: false, help: "Infoblox NIOS: a read-only API user. ServiceNow: a user with the snc_read_only (or itil) role." },
      { key: "secret", label: "Password or API key", type: "password", inGrid: false, help: "Write-only. Leave empty to keep the stored secret. Stored encrypted; never shown again." },
      { key: "dropFolder", label: "Drop folder (Microsoft, CMDB CSV)", type: "text", inGrid: false, help: "Microsoft: where scripts/collectors/microsoft-ddi-collector.ps1 writes IPAM_Export_<time> folders. CMDB CSV: the folder where the newest .csv export is read." },
      { key: "networkView", label: "Network view filter (NIOS)", type: "text", inGrid: false },
      { key: "interval", label: "Every (minutes)", type: "number", required: true, filter: "range", help: "15 to 10080 (one week). Default 1440 (daily)." },
      { key: "enabled", label: "Enabled", type: "select", options: ["Yes", "No"], required: true, filter: "select" },
      { key: "nextRun", label: "Next run (UTC)", type: "text", readOnly: true, inGrid: false }
    ],
    titleOf: r => s(r.name) || "New connector",
    impactOf: rows => `${rows.map(r => s(r.name)).join(", ")} will stop importing. Data already imported stays until a newer import of the same source replaces it.`,
    blank: () => ({ name: "", customer: customers[0]?.name, kind: KIND_LABEL["infoblox-wapi"], interval: 1440, enabled: "Yes", baseUrl: "", username: "", secret: "", dropFolder: "", networkView: "" })
  }), [customers]);

  const rows = useMemo<Row[]>(() => items.map(c => ({
    id: c.id, name: c.name, customer: c.customerName, kind: KIND_LABEL[c.kind] ?? c.kind, status: STATUS_LABEL[c.lastStatus] ?? c.lastStatus,
    lastRun: when(c.lastRunAt), message: c.lastMessage ?? undefined, baseUrl: c.baseUrl ?? undefined, username: c.username ?? undefined, secret: "",
    dropFolder: c.options.dropFolder, networkView: c.options.networkView, interval: c.intervalMinutes, enabled: c.enabled ? "Yes" : "No", nextRun: when(c.nextRunAt)
  })), [items]);

  const toBody = (v: Values) => {
    const kind = Object.entries(KIND_LABEL).find(([, l]) => l === v.kind)?.[0] ?? "infoblox-wapi";
    const options: Record<string, string> = {};
    if (s(v.dropFolder)) options.dropFolder = s(v.dropFolder);
    if (s(v.networkView)) options.networkView = s(v.networkView);
    return {
      customerId: customers.find(c => c.name === v.customer)?.id, name: s(v.name), kind, baseUrl: s(v.baseUrl) || null, username: s(v.username) || null,
      ...(s(v.secret) ? { secret: s(v.secret) } : {}), options, intervalMinutes: Number(v.interval) || 1440, enabled: v.enabled !== "No"
    };
  };
  const asRow = (c: ApiConnector): Row => rows.find(r => r.id === c.id) ?? { id: c.id, name: c.name };
  const ops: CrudOps = {
    create: async v => { const c = await api.post<ApiConnector>("/connectors", toBody(v)); await load(); return asRow(c); },
    update: async (id, v) => { const c = await api.put<ApiConnector>(`/connectors/${id}`, toBody(v)); await load(); return asRow(c); },
    remove: async ids => { for (const id of ids) await api.del(`/connectors/${id}`); await load(); }
  };

  return (
    <>
      {error && <p className="notice error-note">{error}</p>}
      <CrudPage entity={entity} rows={rows} setRows={() => undefined} roleCanEdit={isAdmin} title="Connectors" loading={loading} ops={ops}
        description="Live read-only imports from each company's platforms. The worker runs every enabled connector on its schedule; a failed run keeps the previous data."
        onRecordTitle={onRecordTitle} onDirtyChange={onDirtyChange}
        extra={row => <Actions api={api} id={row.id} canEdit={isAdmin} />} />
    </>
  );
}
