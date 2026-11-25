/**
 * Alerts API (catalogue M14.1 rules, M14.2 feed). Reading needs the 'alerts' grant (RLS); acknowledging and
 * resolving go through synecc.update_alert; rules are managed by platform administrators.
 */
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import type { Database, Queryable } from "./db.js";
import { ApiError, mapDbError } from "./governance.js";

const idParams = z.object({ id: z.uuid() });
const ruleBody = z.object({
  customerId: z.uuid().nullable().optional(),
  name: z.string().trim().min(1).max(120),
  kind: z.enum(["subnet_utilisation", "finding", "connector_failure", "stale_data"]),
  params: z.object({
    threshold: z.number().min(1).max(100).optional(),
    codes: z.array(z.string().regex(/^[A-Z0-9_]{3,60}$/)).max(30).optional(),
    hours: z.number().int().min(1).max(24 * 60).optional()
  }).strict().default({}),
  severity: z.enum(["critical", "warning", "info"]).default("warning"),
  enabled: z.boolean().default(true)
}).strict();

export function registerAlerts(app: FastifyInstance, db: Database): void {
  const run = <T>(req: FastifyRequest, fn: (q: Queryable) => Promise<T>): Promise<T> => {
    if (!req.identity) throw new ApiError(401, "UNAUTHENTICATED", "Sign in required");
    return db.withPerson(req.identity, q => fn(q)).catch((e: unknown) => {
      const code = typeof e === "object" && e !== null && "code" in e ? String((e as { code: unknown }).code) : "";
      if (code === "P0002") throw new ApiError(404, "NOT_FOUND", "Alert not found");
      throw mapDbError(e) ?? e;
    });
  };
  const requireAdmin = async (q: Queryable) => {
    if (!(await q.query<{ ok: boolean }>("SELECT synecc.is_platform_admin() AS ok")).rows[0]?.ok) throw new ApiError(403, "FORBIDDEN", "Only platform administrators can manage alert rules");
  };

  app.get("/api/v1/customers/:id/alerts", req => run(req, async q => {
    const { id } = idParams.parse(req.params);
    const f = z.object({ status: z.enum(["active", "all"]).default("active") }).parse(req.query);
    const r = await q.query(`SELECT a.id, a.severity, a.title, a.detail, a.status, a.object_type AS "objectType", a.first_seen AS "firstSeen", a.last_seen AS "lastSeen",
        a.acknowledged_at AS "acknowledgedAt", p.display_name AS "acknowledgedBy", a.resolved_at AS "resolvedAt", (a.resolved_at IS NOT NULL AND a.resolved_by IS NULL) AS "autoResolved",
        a.comment, r.name AS "ruleName"
      FROM synecc.alert a LEFT JOIN synecc.alert_rule r ON r.id = a.rule_id LEFT JOIN synecc.person p ON p.id = a.acknowledged_by
      WHERE a.customer_id = $1 AND ($2 = 'all' OR a.status <> 'resolved')
      ORDER BY CASE a.status WHEN 'open' THEN 1 WHEN 'acknowledged' THEN 2 ELSE 3 END, CASE a.severity WHEN 'critical' THEN 1 WHEN 'warning' THEN 2 ELSE 3 END, a.last_seen DESC
      LIMIT 5000`, [id, f.status]);
    return { items: r.rows };
  }));

  app.get("/api/v1/alerts/summary", req => run(req, async q => {
    const r = await q.query(`SELECT customer_id AS "customerId", count(*) FILTER (WHERE status = 'open')::int AS open,
        count(*) FILTER (WHERE status = 'open' AND severity = 'critical')::int AS critical, count(*) FILTER (WHERE status = 'acknowledged')::int AS acknowledged
      FROM synecc.alert WHERE status <> 'resolved' GROUP BY customer_id`);
    return { items: r.rows };
  }));

  app.post("/api/v1/alerts/:id", req => run(req, async q => {
    const { id } = idParams.parse(req.params);
    const b = z.object({ status: z.enum(["open", "acknowledged", "resolved"]), comment: z.string().max(1000).optional() }).strict().parse(req.body);
    await q.query("SELECT synecc.update_alert($1, $2, $3)", [id, b.status, b.comment ?? null]);
    return { ok: true };
  }));

  app.get("/api/v1/alert-rules", req => run(req, async q => ({
    items: (await q.query(`SELECT r.id, r.customer_id AS "customerId", c.name AS "customerName", r.name, r.kind, r.params, r.severity, r.enabled, r.updated_at AS "updatedAt"
      FROM synecc.alert_rule r LEFT JOIN synecc.customer c ON c.id = r.customer_id ORDER BY r.name`)).rows
  })));
  app.post("/api/v1/alert-rules", (req, reply) => run(req, async q => {
    await requireAdmin(q);
    const b = ruleBody.parse(req.body);
    const r = await q.query<{ id: string }>("INSERT INTO synecc.alert_rule (customer_id, name, kind, params, severity, enabled) VALUES ($1, $2, $3, $4::jsonb, $5, $6) RETURNING id",
      [b.customerId ?? null, b.name, b.kind, JSON.stringify(b.params), b.severity, b.enabled]);
    reply.status(201);
    return { id: r.rows[0]!.id };
  }));
  app.put("/api/v1/alert-rules/:id", req => run(req, async q => {
    await requireAdmin(q);
    const { id } = idParams.parse(req.params);
    const b = ruleBody.parse(req.body);
    const r = await q.query("UPDATE synecc.alert_rule SET customer_id = $2, name = $3, kind = $4, params = $5::jsonb, severity = $6, enabled = $7, updated_at = now() WHERE id = $1 RETURNING id",
      [id, b.customerId ?? null, b.name, b.kind, JSON.stringify(b.params), b.severity, b.enabled]);
    if (!r.rows.length) throw new ApiError(404, "NOT_FOUND", "Rule not found");
    return { id };
  }));
  app.delete("/api/v1/alert-rules/:id", (req, reply) => run(req, async q => {
    await requireAdmin(q);
    const r = await q.query("DELETE FROM synecc.alert_rule WHERE id = $1 RETURNING id", [idParams.parse(req.params).id]);
    if (!r.rows.length) throw new ApiError(404, "NOT_FOUND", "Rule not found");
    return reply.status(204).send();
  }));
}
