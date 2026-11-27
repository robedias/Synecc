/**
 * Connector registry API (catalogue M04.1, M04.5). Platform administrators add and change connectors; granted
 * people see their status. Secrets are encrypted here before they reach the database and are never returned.
 * "Test connection" performs one read-only call; "Run now" only schedules the worker.
 */
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { decryptSecret, encryptSecret, testConnector, type ConnectorKind } from "@synecc/connectors";
import type { Database, Queryable } from "./db.js";
import { ApiError, mapDbError } from "./governance.js";

const KINDS = ["infoblox-wapi", "infoblox-uddi", "microsoft-collector", "cmdb-csv", "servicenow-cmdb"] as const;
const params = z.object({ id: z.uuid() });
const body = z.object({
  customerId: z.uuid(),
  name: z.string().trim().min(1).max(120),
  kind: z.enum(KINDS),
  baseUrl: z.string().trim().regex(/^https:\/\/[^\s/$.?#][^\s]*$/, "Use an https:// URL").max(300).nullable().optional(),
  username: z.string().trim().max(200).nullable().optional(),
  /** Write-only. Omit or send empty to keep the stored secret. */
  secret: z.string().max(4000).optional(),
  options: z.object({
    pageSize: z.number().int().min(10).max(5000).optional(),
    networkView: z.string().max(100).optional(),
    dnsView: z.string().max(100).optional(),
    version: z.string().regex(/^v\d+\.\d+(\.\d+)?$/).optional(),
    dropFolder: z.string().max(400).optional()
  }).strict().default({}),
  intervalMinutes: z.number().int().min(15).max(10080).default(1440),
  enabled: z.boolean().default(true)
}).strict();

const SELECT = `SELECT c.id, c.customer_id AS "customerId", cu.name AS "customerName", c.name, c.kind, c.base_url AS "baseUrl", c.username, c.options,
  c.interval_minutes AS "intervalMinutes", c.enabled, c.next_run_at AS "nextRunAt", c.last_run_at AS "lastRunAt", c.last_status AS "lastStatus",
  c.last_message AS "lastMessage", c.updated_at AS "updatedAt"
  FROM synecc.connector c JOIN synecc.customer cu ON cu.id = c.customer_id`;

async function requireAdmin(q: Queryable): Promise<void> {
  const ok = (await q.query<{ ok: boolean }>("SELECT synecc.is_platform_admin() AS ok")).rows[0]?.ok;
  if (!ok) throw new ApiError(403, "FORBIDDEN", "Only platform administrators can manage connectors");
}

export function registerConnectors(app: FastifyInstance, db: Database, key: Buffer | undefined): void {
  const run = <T>(req: FastifyRequest, fn: (q: Queryable) => Promise<T>): Promise<T> => {
    if (!req.identity) throw new ApiError(401, "UNAUTHENTICATED", "Sign in required");
    return db.withPerson(req.identity, q => fn(q)).catch((e: unknown) => { throw mapDbError(e) ?? e; });
  };
  const needKey = (): Buffer => { if (!key) throw new ApiError(503, "SECRETS_UNAVAILABLE", "SYNECC_SECRET_KEY is not configured on the server"); return key; };

  app.get("/api/v1/connectors", req => run(req, async q => ({ items: (await q.query(`${SELECT} ORDER BY cu.name, c.name`)).rows })));

  app.post("/api/v1/connectors", (req, reply) => run(req, async q => {
    await requireAdmin(q);
    const b = body.parse(req.body);
    const r = await q.query<{ id: string }>(`INSERT INTO synecc.connector (customer_id, name, kind, base_url, username, options, interval_minutes, enabled)
      VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8) RETURNING id`,
      [b.customerId, b.name, b.kind, b.baseUrl ?? null, b.username ?? null, JSON.stringify(b.options), b.intervalMinutes, b.enabled]);
    const id = r.rows[0]!.id;
    if (b.secret) await q.query("UPDATE synecc.connector SET secret_ciphertext = $2 WHERE id = $1", [id, encryptSecret(b.secret, needKey(), id)]);
    reply.status(201);
    return (await q.query(`${SELECT} WHERE c.id = $1`, [id])).rows[0];
  }));

  app.put("/api/v1/connectors/:id", req => run(req, async q => {
    await requireAdmin(q);
    const { id } = params.parse(req.params);
    const b = body.parse(req.body);
    const r = await q.query(`UPDATE synecc.connector SET customer_id = customer_id, name = $2, kind = $3, base_url = $4, username = $5, options = $6::jsonb,
      interval_minutes = $7, enabled = $8, updated_at = now() WHERE id = $1 AND customer_id = $9 RETURNING id`,
      [id, b.name, b.kind, b.baseUrl ?? null, b.username ?? null, JSON.stringify(b.options), b.intervalMinutes, b.enabled, b.customerId]);
    if (!r.rows.length) throw new ApiError(404, "NOT_FOUND", "Connector not found");
    if (b.secret) await q.query("UPDATE synecc.connector SET secret_ciphertext = $2 WHERE id = $1", [id, encryptSecret(b.secret, needKey(), id)]);
    return (await q.query(`${SELECT} WHERE c.id = $1`, [id])).rows[0];
  }));

  app.delete("/api/v1/connectors/:id", (req, reply) => run(req, async q => {
    await requireAdmin(q);
    const r = await q.query("DELETE FROM synecc.connector WHERE id = $1 RETURNING id", [params.parse(req.params).id]);
    if (!r.rows.length) throw new ApiError(404, "NOT_FOUND", "Connector not found");
    return reply.status(204).send();
  }));

  app.post("/api/v1/connectors/:id/run", { config: { rateLimit: { max: 10, timeWindow: "1 minute" } } }, req => run(req, async q => {
    await requireAdmin(q);
    const r = await q.query("UPDATE synecc.connector SET next_run_at = now(), updated_at = now() WHERE id = $1 AND enabled RETURNING id", [params.parse(req.params).id]);
    if (!r.rows.length) throw new ApiError(404, "NOT_FOUND", "Connector not found or disabled");
    return { scheduled: true, message: "Queued: the worker runs it within a minute." };
  }));

  app.post("/api/v1/connectors/:id/test", { config: { rateLimit: { max: 10, timeWindow: "1 minute" } } }, req => run(req, async q => {
    await requireAdmin(q);
    const { id } = params.parse(req.params);
    const c = (await q.query<{ kind: ConnectorKind; baseUrl: string | null; username: string | null; options: Record<string, unknown> }>(`${SELECT} WHERE c.id = $1`, [id])).rows[0];
    if (!c) throw new ApiError(404, "NOT_FOUND", "Connector not found");
    const cipher = (await q.query<{ s: string | null }>("SELECT synecc.connector_secret($1) AS s", [id])).rows[0]?.s ?? null;
    try {
      const message = await testConnector({ kind: c.kind, baseUrl: c.baseUrl, username: c.username, options: c.options, secret: cipher ? decryptSecret(cipher, needKey(), id) : null,
        http: { timeoutMs: 20000, retries: 1 } });
      return { ok: true, message };
    } catch (e) {
      if (e instanceof ApiError) throw e;
      return { ok: false, message: e instanceof Error ? e.message : "Connection failed" };
    }
  }));
}
