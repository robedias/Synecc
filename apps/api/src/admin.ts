/**
 * Administration API (catalogue M19.2, M19.3): system health for platform administrators, and the platform defaults
 * and retention settings (read by everyone signed in, changed by administrators only, audited).
 */
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import type { Database, Queryable } from "./db.js";
import { ApiError, mapDbError } from "./governance.js";

const started = Date.now();
/** Allowed settings with their range; anything else is refused. */
export const SETTINGS: Record<string, { label: string; min: number; max: number; unit: string }> = {
  "defaults.util_warn": { label: "Utilisation warning for new companies", min: 1, max: 99, unit: "%" },
  "defaults.util_crit": { label: "Utilisation critical for new companies", min: 2, max: 100, unit: "%" },
  "defaults.connector_interval_minutes": { label: "Interval of new connectors", min: 15, max: 10080, unit: "minutes" },
  "retention.object_change_days": { label: "Keep the inventory change log", min: 30, max: 3650, unit: "days" },
  "retention.finding_history_days": { label: "Keep resolved findings", min: 30, max: 3650, unit: "days" },
  "retention.import_error_days": { label: "Keep import errors (raw payloads)", min: 7, max: 365, unit: "days" },
  "retention.utilisation_snapshot_days": { label: "Keep daily utilisation history", min: 30, max: 3650, unit: "days" },
  "retention.import_run_days": { label: "Keep import runs (the latest of each source is always kept)", min: 30, max: 3650, unit: "days" },
  "retention.alert_resolved_days": { label: "Keep resolved alerts", min: 30, max: 3650, unit: "days" }
};

export function registerAdmin(app: FastifyInstance, db: Database): void {
  const run = <T>(req: FastifyRequest, fn: (q: Queryable, personId: string) => Promise<T>): Promise<T> => {
    if (!req.identity) throw new ApiError(401, "UNAUTHENTICATED", "Sign in required");
    return db.withPerson(req.identity, fn).catch((e: unknown) => { throw mapDbError(e) ?? e; });
  };
  const requireAdmin = async (q: Queryable) => {
    if (!(await q.query<{ ok: boolean }>("SELECT synecc.is_platform_admin() AS ok")).rows[0]?.ok) throw new ApiError(403, "FORBIDDEN", "Platform administrators only");
  };

  app.get("/api/v1/admin/health", req => run(req, async q => {
    await requireAdmin(q);
    const t = Date.now();
    const health = (await q.query<{ h: Record<string, unknown> }>("SELECT synecc.system_health() AS h")).rows[0]?.h ?? {};
    return { ...health, api: { uptimeSeconds: Math.round((t - started) / 1000), node: process.version, dbRoundTripMs: Date.now() - t, environment: process.env.SYNECC_ENV ?? "unknown" } };
  }));

  app.get("/api/v1/settings", req => run(req, async q => {
    const rows = (await q.query<{ key: string; value: unknown; updatedAt: string }>(`SELECT key, value, updated_at AS "updatedAt" FROM synecc.platform_setting WHERE key !~ '^state\\.' ORDER BY key`)).rows;
    return { items: rows.filter(r => SETTINGS[r.key]).map(r => ({ ...r, ...SETTINGS[r.key] })) };
  }));

  app.put("/api/v1/settings/:key", req => run(req, async (q, personId) => {
    await requireAdmin(q);
    const { key } = z.object({ key: z.string().regex(/^[a-z][a-z0-9_.]{2,60}$/) }).parse(req.params);
    const def = SETTINGS[key];
    if (!def) throw new ApiError(404, "NOT_FOUND", "Unknown setting");
    const { value } = z.object({ value: z.number().int().min(def.min).max(def.max) }).strict().parse(req.body);
    if (key === "defaults.util_warn" || key === "defaults.util_crit") {
      const other = (await q.query<{ v: number }>("SELECT synecc.setting_int($1, $2) AS v", [key === "defaults.util_warn" ? "defaults.util_crit" : "defaults.util_warn", key === "defaults.util_warn" ? 95 : 80])).rows[0]!.v;
      if ((key === "defaults.util_warn" && value >= other) || (key === "defaults.util_crit" && value <= other)) throw new ApiError(400, "INVALID_VALUE", "The warning threshold must be lower than the critical one");
    }
    const r = await q.query("UPDATE synecc.platform_setting SET value = $2::jsonb, updated_by = $3, updated_at = now() WHERE key = $1 RETURNING key", [key, JSON.stringify(value), personId]);
    if (!r.rows.length) throw new ApiError(404, "NOT_FOUND", "Unknown setting");
    return { key, value, ...def };
  }));
}
