/**
 * Connector scheduler (catalogue M04.1, M04.4). Picks due connectors (FOR UPDATE SKIP LOCKED, so several workers
 * never run the same one), fetches read-only, loads the snapshot in one transaction, refreshes usage and findings,
 * and records the outcome. A failed run leaves the previous snapshot untouched.
 */
import { decryptSecret, runConnector, type ConnectorKind, type ConnectorSpec, type HttpOptions, type ImportResult } from "@synecc/connectors";
import { loadSnapshot, type Sql } from "./load.js";

export interface TxSql extends Sql { query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<{ rows: T[] }> }

interface ConnectorRow { id: string; customer_id: string; name: string; kind: ConnectorKind; base_url: string | null; username: string | null; secret_ciphertext: string | null; options: ConnectorSpec["options"]; interval_minutes: number }

export interface SchedulerDeps {
  /** Runs fn inside one transaction on the owner connection. */
  transaction<T>(fn: (q: TxSql) => Promise<T>): Promise<T>;
  key: Buffer;
  http?: Partial<HttpOptions>;
  run?: (spec: ConnectorSpec) => Promise<ImportResult>;
  log?: (m: string) => void;
}

/** Universal DDI incremental runs fall back to a full run when the last full one is older than this. */
export const FULL_RECONCILE_DAYS = 7;

const sourceLabel = (r: ConnectorRow) => {
  const platform = r.kind === "infoblox-wapi" ? "infoblox-nios" : r.kind === "infoblox-uddi" ? "infoblox-uddi" : r.kind === "microsoft-collector" ? "microsoft-ipam" : "cmdb";
  return `${platform}:${r.name.toLowerCase().replace(/[^a-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80) || r.id.slice(0, 8)}`;
};

/** Runs every connector that is due now. Returns how many ran. */
export async function runDueConnectors(deps: SchedulerDeps): Promise<number> {
  const log = deps.log ?? (() => undefined);
  let ran = 0;
  for (;;) {
    // Claim one due connector at a time.
    const claimed = await deps.transaction(async q => {
      const r = (await q.query<ConnectorRow>(`SELECT id, customer_id, name, kind, base_url, username, secret_ciphertext, options, interval_minutes
        FROM synecc.connector WHERE enabled AND next_run_at <= now() AND last_status <> 'running'
        ORDER BY next_run_at LIMIT 1 FOR UPDATE SKIP LOCKED`)).rows[0];
      if (r) await q.query("UPDATE synecc.connector SET last_status = 'running', last_run_at = now(), last_message = NULL WHERE id = $1", [r.id]);
      return r;
    });
    if (!claimed) return ran;
    ran++;
    const started = Date.now();
    try {
      // Universal DDI runs incrementally from the last watermark, with a full reconcile at least once a week.
      const since = claimed.kind === "infoblox-uddi" ? await deps.transaction(async q => (await q.query<{ since: string | null }>(`SELECT CASE
          WHEN max(started_at) FILTER (WHERE mode = 'full' AND status = 'succeeded') > now() - make_interval(days => $2)
          THEN to_char(max(watermark) FILTER (WHERE status IN ('succeeded', 'partial')) AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END AS since
        FROM synecc.import_run WHERE connector_id = $1`, [claimed.id, FULL_RECONCILE_DAYS])).rows[0]?.since ?? undefined) : undefined;
      const spec: ConnectorSpec = {
        kind: claimed.kind, baseUrl: claimed.base_url, username: claimed.username, options: claimed.options ?? {}, http: deps.http, since,
        secret: claimed.secret_ciphertext ? decryptSecret(claimed.secret_ciphertext, deps.key, claimed.id) : null
      };
      const result = await (deps.run ?? runConnector)(spec);
      const summary = await deps.transaction(q => loadSnapshot(q, { customerId: claimed.customer_id, source: sourceLabel(claimed), result, connectorId: claimed.id }));
      const changed = Object.values(summary.counts).reduce((n, c) => ({ created: n.created + c.created, updated: n.updated + c.updated, deleted: n.deleted + c.deleted }), { created: 0, updated: 0, deleted: 0 });
      const msg = `${result.mode === "incremental" ? "Incremental" : "Full"} run${summary.status === "partial" ? " (partial: nothing removed)" : ""}: ${changed.created} new, ${changed.updated} changed, ${changed.deleted} removed; `
        + `${summary.subnets} subnets, ${summary.addresses} addresses, ${summary.records} records, ${summary.zones} zones in ${Math.round((Date.now() - started) / 1000)} s`;
      await deps.transaction(q => q.query(`UPDATE synecc.connector SET last_status = 'succeeded', last_message = $2,
        next_run_at = now() + make_interval(mins => interval_minutes) WHERE id = $1`, [claimed.id, msg]));
      log(`${claimed.name}: ${msg}`);
    } catch (e) {
      const msg = (e instanceof Error ? e.message : String(e)).slice(0, 500);
      // Retry sooner than the normal interval, but not in a tight loop.
      await deps.transaction(q => q.query(`UPDATE synecc.connector SET last_status = 'failed', last_message = $2,
        next_run_at = now() + make_interval(mins => least(interval_minutes, 60)) WHERE id = $1`, [claimed.id, msg]));
      log(`${claimed.name}: FAILED ${msg}`);
    }
  }
}

/** Re-evaluates alert rules for every company (time-based rules such as stale data change without an import). */
export async function evaluateAllAlerts(deps: Pick<SchedulerDeps, "transaction">): Promise<number> {
  return deps.transaction(async q => {
    const r = await q.query<{ n: number }>("SELECT coalesce(sum(synecc.evaluate_alerts(id)), 0)::int AS n FROM synecc.customer");
    return r.rows[0]?.n ?? 0;
  });
}
/** Records that the worker is alive (shown in System health, M19.3). */
export async function heartbeat(deps: Pick<SchedulerDeps, "transaction">, info: Record<string, unknown> = {}): Promise<void> {
  await deps.transaction(q => q.query(`INSERT INTO synecc.platform_setting (key, value) VALUES ('state.worker_heartbeat', jsonb_build_object('at', now()) || $1::jsonb)
    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`, [JSON.stringify(info)]));
}

/** Applies the retention rules (M19.2) when the last run is older than a day. Returns the rows removed, or undefined when not due. */
export async function retentionIfDue(deps: Pick<SchedulerDeps, "transaction">): Promise<Record<string, number> | undefined> {
  return deps.transaction(async q => {
    const due = (await q.query<{ due: boolean }>(`SELECT coalesce((SELECT (value ->> 'at')::timestamptz < now() - interval '1 day' FROM synecc.platform_setting WHERE key = 'state.last_retention'), true) AS due`)).rows[0]?.due;
    if (!due) return undefined;
    return (await q.query<{ r: Record<string, number> }>("SELECT synecc.apply_retention() AS r")).rows[0]?.r;
  });
}