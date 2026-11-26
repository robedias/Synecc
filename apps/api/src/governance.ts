/**
 * Governance API (catalogue M03.1-M03.3, M02.5, M16.2): customers, teams, people, access grants, audit,
 * the signed-in person's profile and preferences.
 * Reads return only what row-level security allows. Changes need a platform administrator; the database
 * enforces the same rule again, so a bug here cannot widen access.
 */
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import type { Database, Queryable } from "./db.js";

export class ApiError extends Error {
  constructor(readonly statusCode: number, readonly code: string, message: string) { super(message); }
}

const MODULES = ["dns", "dhcp", "ipam", "devices", "audit", "planning", "reports", "alerts", "security", "logs", "tickets"] as const;
const ROLES = ["viewer", "operator", "auditor", "customer_admin"] as const;

const id = z.uuid();
const params = z.object({ id });
const text = (max: number) => z.string().trim().max(max);
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}(T[\d:.]+(Z|[+-]\d{2}:\d{2})?)?$/, "Use YYYY-MM-DD");

const customerBody = z.object({
  code: z.string().trim().toUpperCase().regex(/^[A-Z0-9][A-Z0-9-]{1,15}$/, "2-16 letters, digits or dashes").nullable().optional(),
  name: text(120).min(1),
  status: z.enum(["onboarding", "active", "suspended"]).default("onboarding"),
  platforms: text(300).default(""),
  ownerTeamId: id.nullable().optional(),
  utilWarn: z.coerce.number().int().min(1).max(99).default(80),
  utilCrit: z.coerce.number().int().min(2).max(100).default(95)
}).strict().refine(c => c.utilWarn < c.utilCrit, { message: "The warning threshold must be lower than the critical one", path: ["utilWarn"] });

const teamBody = z.object({
  name: text(120).min(1),
  description: text(1000).default(""),
  status: z.enum(["active", "inactive"]).default("active")
}).strict();

const personBody = z.object({
  email: z.email().transform(e => e.toLowerCase()),
  displayName: text(120).min(1),
  homeCustomerId: id.nullable().optional(),
  isPlatformAdmin: z.boolean().default(false),
  timeZone: text(64).default("Etc/GMT"),
  status: z.enum(["active", "disabled"]).default("active")
}).strict();

const grantBody = z.object({
  customerId: id,
  subjectPersonId: id.nullable().optional(),
  subjectTeamId: id.nullable().optional(),
  role: z.enum(ROLES),
  modules: z.array(z.enum(MODULES)).min(1).max(MODULES.length),
  validFrom: isoDate.optional(),
  validTo: isoDate.nullable().optional()
}).strict().refine(g => !!g.subjectPersonId !== !!g.subjectTeamId, { message: "Give exactly one of subjectPersonId or subjectTeamId" });

const membersBody = z.object({ personIds: z.array(id).max(5000) }).strict();
const preferencesBody = z.object({ timeZone: text(64).optional(), palette: z.string().regex(/^[a-z0-9-]{1,40}$/).optional(),
  defaultCustomerId: id.nullable().optional(), startScreen: z.string().regex(/^[a-z0-9-]{2,40}$/).nullable().optional() }).strict();
const reviewBody = z.object({ customerId: id, notes: text(2000).optional(), revoked: z.number().int().min(0).max(100000).default(0) }).strict();
const auditQuery = z.object({ entity: z.enum(["customer", "person", "team", "team_member", "access_grant", "session", "connector", "alert_rule", "finding_suppression", "access_review"]).optional(), limit: z.coerce.number().int().min(1).max(500).default(100) });

const CUSTOMER_SELECT = `
  SELECT c.id, c.code, c.name, c.status, c.platforms, c.owner_team_id AS "ownerTeamId", t.name AS "ownerTeamName",
         c.created_at AS "createdAt", c.updated_at AS "updatedAt", c.util_warn AS "utilWarn", c.util_crit AS "utilCrit"
    FROM synecc.customer c LEFT JOIN synecc.team t ON t.id = c.owner_team_id`;
const TEAM_SELECT = `
  SELECT t.id, t.name, t.description, t.status, (SELECT count(*)::int FROM synecc.team_member m WHERE m.team_id = t.id) AS members,
         t.updated_at AS "updatedAt"
    FROM synecc.team t`;
const PERSON_SELECT = `
  SELECT p.id, p.email, p.display_name AS "displayName", p.home_customer_id AS "homeCustomerId", c.name AS "homeCustomerName",
         CASE WHEN p.home_customer_id IS NULL THEN 'systal' ELSE 'customer' END AS kind,
         p.is_platform_admin AS "isPlatformAdmin", p.time_zone AS "timeZone", p.palette, p.status,
         p.idp_subject NOT LIKE 'pending:%' AS "signedInOnce", p.updated_at AS "updatedAt",
         p.default_customer_id AS "defaultCustomerId", p.start_screen AS "startScreen"
    FROM synecc.person p LEFT JOIN synecc.customer c ON c.id = p.home_customer_id`;
const GRANT_SELECT = `
  SELECT g.id, g.customer_id AS "customerId", c.name AS "customerName",
         g.subject_person_id AS "subjectPersonId", g.subject_team_id AS "subjectTeamId",
         coalesce(p.display_name, t.name) AS "subjectName", CASE WHEN g.subject_team_id IS NULL THEN 'person' ELSE 'team' END AS "subjectKind",
         g.role, g.modules::text[] AS modules, g.valid_from AS "validFrom", g.valid_to AS "validTo",
         (g.valid_from <= now() AND (g.valid_to IS NULL OR g.valid_to > now())) AS active
    FROM synecc.access_grant g
    LEFT JOIN synecc.customer c ON c.id = g.customer_id
    LEFT JOIN synecc.person p ON p.id = g.subject_person_id
    LEFT JOIN synecc.team t ON t.id = g.subject_team_id`;

/** Maps PostgreSQL errors to API errors without leaking SQL details. */
export function mapDbError(e: unknown): ApiError | undefined {
  const code = typeof e === "object" && e !== null && "code" in e ? String((e as { code: unknown }).code) : "";
  if (code === "42501") return new ApiError(403, "FORBIDDEN", "You are not allowed to do this");
  if (code === "23505") return new ApiError(409, "CONFLICT", "A record with the same unique value already exists");
  if (code === "23503") return new ApiError(409, "IN_USE", "The record is referenced by, or refers to, a record that does not exist");
  if (code === "23514" || code === "22023" || code === "22P02" || code === "22007" || code === "22008") return new ApiError(400, "INVALID_VALUE", "A value is not valid");
  return undefined;
}

async function requireAdmin(q: Queryable): Promise<void> {
  const r = await q.query<{ ok: boolean }>("SELECT synecc.is_platform_admin() AS ok");
  if (!r.rows[0]?.ok) throw new ApiError(403, "FORBIDDEN", "Only platform administrators can change governance records");
}

async function one<T>(q: Queryable, sql: string, args: unknown[]): Promise<T> {
  const r = await q.query<T>(sql, args);
  const row = r.rows[0];
  if (!row) throw new ApiError(404, "NOT_FOUND", "Record not found");
  return row;
}

export function registerGovernance(app: FastifyInstance, db: Database): void {
  const run = <T>(req: FastifyRequest, fn: (q: Queryable, personId: string) => Promise<T>): Promise<T> => {
    if (!req.identity) throw new ApiError(401, "UNAUTHENTICATED", "Sign in required");
    return db.withPerson(req.identity, fn).catch((e: unknown) => { throw mapDbError(e) ?? e; });
  };

  /* ---------- Me ---------- */
  app.get("/api/v1/me", req => run(req, async (q, personId) => {
    // M16.2: the first call of a new identity-provider session is recorded as a sign-in (once per session id).
    if (req.identity?.sessionId) await q.query("SELECT synecc.audit_session('sign_in', $1, $2::jsonb)", [req.identity.sessionId, JSON.stringify({ client: req.headers["user-agent"] ?? "" })]);
    const person = await one(q, `${PERSON_SELECT} WHERE p.id = $1`, [personId]);
    const grants = (await q.query(`${GRANT_SELECT} WHERE g.valid_from <= now() AND (g.valid_to IS NULL OR g.valid_to > now()) ORDER BY c.name`)).rows;
    return { person, grants };
  }));

  /** Called by the web app right before it redirects to the identity provider to sign out. */
  app.post("/api/v1/me/sign-out", (req, reply) => run(req, async q => {
    if (req.identity?.sessionId) await q.query("SELECT synecc.audit_session('sign_out', $1, $2::jsonb)", [req.identity.sessionId, JSON.stringify({ client: req.headers["user-agent"] ?? "" })]);
    return reply.status(204).send();
  }));

  app.patch("/api/v1/me/preferences", req => run(req, async (q, personId) => {
    const b = preferencesBody.parse(req.body);
    await q.query("SELECT synecc.set_my_preferences($1, $2)", [b.timeZone ?? null, b.palette ?? null]);
    if (b.defaultCustomerId !== undefined || b.startScreen !== undefined) {
      const cur = await one<{ defaultCustomerId: string | null; startScreen: string | null }>(q, `${PERSON_SELECT} WHERE p.id = $1`, [personId]);
      await q.query("SELECT synecc.set_my_start($1, $2)", [b.defaultCustomerId === undefined ? cur.defaultCustomerId : b.defaultCustomerId, b.startScreen === undefined ? cur.startScreen : b.startScreen]);
    }
    return one(q, `${PERSON_SELECT} WHERE p.id = $1`, [personId]);
  }));

  /* ---------- Customers ---------- */
  app.get("/api/v1/customers", req => run(req, async q => ({ items: (await q.query(`${CUSTOMER_SELECT} ORDER BY c.name`)).rows })));
  app.get("/api/v1/customers/:id", req => run(req, q => one(q, `${CUSTOMER_SELECT} WHERE c.id = $1`, [params.parse(req.params).id])));
  app.post("/api/v1/customers", (req, reply) => run(req, async q => {
    await requireAdmin(q);
    const b = customerBody.parse(req.body);
    const { id: newId } = await one<{ id: string }>(q, "INSERT INTO synecc.customer (code, name, status, platforms, owner_team_id, util_warn, util_crit) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id",
      [b.code ?? null, b.name, b.status, b.platforms, b.ownerTeamId ?? null, b.utilWarn, b.utilCrit]);
    reply.status(201);
    return one(q, `${CUSTOMER_SELECT} WHERE c.id = $1`, [newId]);
  }));
  app.put("/api/v1/customers/:id", req => run(req, async q => {
    await requireAdmin(q);
    const { id: cid } = params.parse(req.params);
    const b = customerBody.parse(req.body);
    await one(q, "UPDATE synecc.customer SET code = $2, name = $3, status = $4, platforms = $5, owner_team_id = $6, util_warn = $7, util_crit = $8, updated_at = now() WHERE id = $1 RETURNING id",
      [cid, b.code ?? null, b.name, b.status, b.platforms, b.ownerTeamId ?? null, b.utilWarn, b.utilCrit]);
    return one(q, `${CUSTOMER_SELECT} WHERE c.id = $1`, [cid]);
  }));
  app.delete("/api/v1/customers/:id", (req, reply) => run(req, async q => {
    await requireAdmin(q);
    await one(q, "DELETE FROM synecc.customer WHERE id = $1 RETURNING id", [params.parse(req.params).id]);
    return reply.status(204).send();
  }));

  /* ---------- Teams ---------- */
  app.get("/api/v1/teams", req => run(req, async q => ({ items: (await q.query(`${TEAM_SELECT} ORDER BY t.name`)).rows })));
  app.post("/api/v1/teams", (req, reply) => run(req, async q => {
    await requireAdmin(q);
    const b = teamBody.parse(req.body);
    const { id: tid } = await one<{ id: string }>(q, "INSERT INTO synecc.team (name, description, status) VALUES ($1, $2, $3) RETURNING id", [b.name, b.description, b.status]);
    reply.status(201);
    return one(q, `${TEAM_SELECT} WHERE t.id = $1`, [tid]);
  }));
  app.put("/api/v1/teams/:id", req => run(req, async q => {
    await requireAdmin(q);
    const { id: tid } = params.parse(req.params);
    const b = teamBody.parse(req.body);
    await one(q, "UPDATE synecc.team SET name = $2, description = $3, status = $4, updated_at = now() WHERE id = $1 RETURNING id", [tid, b.name, b.description, b.status]);
    return one(q, `${TEAM_SELECT} WHERE t.id = $1`, [tid]);
  }));
  app.delete("/api/v1/teams/:id", (req, reply) => run(req, async q => {
    await requireAdmin(q);
    await one(q, "DELETE FROM synecc.team WHERE id = $1 RETURNING id", [params.parse(req.params).id]);
    return reply.status(204).send();
  }));
  app.get("/api/v1/teams/:id/members", req => run(req, async q => {
    const { id: tid } = params.parse(req.params);
    await one(q, "SELECT id FROM synecc.team WHERE id = $1", [tid]);
    return { items: (await q.query(`${PERSON_SELECT} JOIN synecc.team_member m ON m.person_id = p.id WHERE m.team_id = $1 ORDER BY p.display_name`, [tid])).rows };
  }));
  app.put("/api/v1/teams/:id/members", req => run(req, async q => {
    await requireAdmin(q);
    const { id: tid } = params.parse(req.params);
    const b = membersBody.parse(req.body);
    await one(q, "SELECT id FROM synecc.team WHERE id = $1", [tid]);
    await q.query("DELETE FROM synecc.team_member WHERE team_id = $1 AND NOT (person_id = ANY ($2::uuid[]))", [tid, b.personIds]);
    await q.query("INSERT INTO synecc.team_member (team_id, person_id) SELECT $1, unnest($2::uuid[]) ON CONFLICT DO NOTHING", [tid, b.personIds]);
    return { items: (await q.query(`${PERSON_SELECT} JOIN synecc.team_member m ON m.person_id = p.id WHERE m.team_id = $1 ORDER BY p.display_name`, [tid])).rows };
  }));

  /* ---------- People ---------- */
  app.get("/api/v1/people", req => run(req, async q => ({ items: (await q.query(`${PERSON_SELECT} ORDER BY p.display_name`)).rows })));
  app.post("/api/v1/people", (req, reply) => run(req, async q => {
    await requireAdmin(q);
    const b = personBody.parse(req.body);
    // The identity link is made at first sign-in by ensure_person(); an administrator never types a subject.
    const { id: pid } = await one<{ id: string }>(q, `INSERT INTO synecc.person (idp_subject, email, display_name, home_customer_id, is_platform_admin, time_zone, status)
      VALUES ('pending:' || $1, $1, $2, $3, $4, $5, $6) RETURNING id`, [b.email, b.displayName, b.homeCustomerId ?? null, b.isPlatformAdmin, b.timeZone, b.status]);
    reply.status(201);
    return one(q, `${PERSON_SELECT} WHERE p.id = $1`, [pid]);
  }));
  app.put("/api/v1/people/:id", req => run(req, async (q, me) => {
    await requireAdmin(q);
    const { id: pid } = params.parse(req.params);
    const b = personBody.parse(req.body);
    if (pid === me && (!b.isPlatformAdmin || b.status !== "active")) throw new ApiError(409, "SELF_LOCKOUT", "You cannot remove your own administrator rights or disable yourself");
    await one(q, `UPDATE synecc.person SET email = $2, display_name = $3, home_customer_id = $4, is_platform_admin = $5, time_zone = $6, status = $7, updated_at = now()
      WHERE id = $1 RETURNING id`, [pid, b.email, b.displayName, b.homeCustomerId ?? null, b.isPlatformAdmin, b.timeZone, b.status]);
    return one(q, `${PERSON_SELECT} WHERE p.id = $1`, [pid]);
  }));
  app.delete("/api/v1/people/:id", (req, reply) => run(req, async (q, me) => {
    await requireAdmin(q);
    const { id: pid } = params.parse(req.params);
    if (pid === me) throw new ApiError(409, "SELF_LOCKOUT", "You cannot delete yourself");
    await one(q, "DELETE FROM synecc.person WHERE id = $1 RETURNING id", [pid]);
    return reply.status(204).send();
  }));

  /* ---------- Access grants ---------- */
  app.get("/api/v1/grants", req => run(req, async q => ({ items: (await q.query(`${GRANT_SELECT} ORDER BY c.name, "subjectName"`)).rows })));
  app.post("/api/v1/grants", (req, reply) => run(req, async q => {
    await requireAdmin(q);
    const b = grantBody.parse(req.body);
    const { id: gid } = await one<{ id: string }>(q, `INSERT INTO synecc.access_grant (customer_id, subject_person_id, subject_team_id, role, modules, valid_from, valid_to)
      VALUES ($1, $2, $3, $4, string_to_array($5::text, ',')::synecc.module[], coalesce($6::timestamptz, now()), $7) RETURNING id`,
      [b.customerId, b.subjectPersonId ?? null, b.subjectTeamId ?? null, b.role, b.modules.join(","), b.validFrom ?? null, b.validTo ?? null]);
    reply.status(201);
    return one(q, `${GRANT_SELECT} WHERE g.id = $1`, [gid]);
  }));
  app.put("/api/v1/grants/:id", req => run(req, async q => {
    await requireAdmin(q);
    const { id: gid } = params.parse(req.params);
    const b = grantBody.parse(req.body);
    await one(q, `UPDATE synecc.access_grant SET customer_id = $2, subject_person_id = $3, subject_team_id = $4, role = $5, modules = string_to_array($6::text, ',')::synecc.module[],
      valid_from = coalesce($7::timestamptz, valid_from), valid_to = $8 WHERE id = $1 RETURNING id`,
      [gid, b.customerId, b.subjectPersonId ?? null, b.subjectTeamId ?? null, b.role, b.modules.join(","), b.validFrom ?? null, b.validTo ?? null]);
    return one(q, `${GRANT_SELECT} WHERE g.id = $1`, [gid]);
  }));
  app.delete("/api/v1/grants/:id", (req, reply) => run(req, async q => {
    await requireAdmin(q);
    await one(q, "DELETE FROM synecc.access_grant WHERE id = $1 RETURNING id", [params.parse(req.params).id]);
    return reply.status(204).send();
  }));

  /* ---------- Access review (M03.4, administrators) ---------- */
  app.get("/api/v1/access-review", req => run(req, async q => {
    await requireAdmin(q);
    const grants = (await q.query(`WITH last AS (SELECT * FROM synecc.last_sign_ins())
      SELECT g.id, g.customer_id AS "customerId", c.name AS "customerName", CASE WHEN g.subject_team_id IS NULL THEN 'person' ELSE 'team' END AS "subjectKind",
             coalesce(p.display_name, t.name) AS "subjectName", p.email, g.role, g.modules::text[] AS modules, g.valid_from AS "validFrom", g.valid_to AS "validTo",
             (g.valid_to IS NOT NULL AND g.valid_to <= now()) AS expired, (g.valid_from > now()) AS future,
             (g.valid_to > now() AND g.valid_to <= now() + interval '30 days') AS "endingSoon",
             (p.id IS NOT NULL AND p.idp_subject LIKE 'pending:%') AS "neverSignedIn", (p.status = 'disabled' OR t.status = 'inactive') AS disabled,
             l.last_sign_in AS "lastSignIn", (p.id IS NOT NULL AND p.idp_subject NOT LIKE 'pending:%' AND (l.last_sign_in IS NULL OR l.last_sign_in < now() - interval '90 days')) AS inactive,
             (t.id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM synecc.team_member m WHERE m.team_id = t.id)) AS "emptyTeam"
        FROM synecc.access_grant g JOIN synecc.customer c ON c.id = g.customer_id
        LEFT JOIN synecc.person p ON p.id = g.subject_person_id LEFT JOIN synecc.team t ON t.id = g.subject_team_id LEFT JOIN last l ON l.person_id = p.id
       ORDER BY c.name, 5`)).rows;
    const reviews = (await q.query(`SELECT DISTINCT ON (r.customer_id) r.customer_id AS "customerId", r.reviewed_at AS "reviewedAt", p.display_name AS "reviewedBy", r.notes, r.grants, r.revoked
      FROM synecc.access_review r LEFT JOIN synecc.person p ON p.id = r.reviewed_by ORDER BY r.customer_id, r.reviewed_at DESC`)).rows;
    return { grants, reviews, intervalDays: 90 };
  }));
  app.post("/api/v1/access-reviews", (req, reply) => run(req, async (q, personId) => {
    await requireAdmin(q);
    const b = reviewBody.parse(req.body);
    const n = (await q.query<{ n: number }>("SELECT count(*)::int AS n FROM synecc.access_grant WHERE customer_id = $1", [b.customerId])).rows[0]?.n ?? 0;
    await one(q, "SELECT id FROM synecc.customer WHERE id = $1", [b.customerId]);
    const r = await one(q, `INSERT INTO synecc.access_review (customer_id, reviewed_by, grants, revoked, notes) VALUES ($1, $2, $3, $4, $5)
      RETURNING id, customer_id AS "customerId", reviewed_at AS "reviewedAt"`, [b.customerId, personId, n, b.revoked, b.notes || null]);
    reply.status(201);
    return r;
  }));

  /* ---------- Audit (administrators; RLS returns nothing to others) ---------- */
  app.get("/api/v1/audit", req => run(req, async q => {
    await requireAdmin(q);
    const a = auditQuery.parse(req.query);
    const r = await q.query(`SELECT e.id::text, e.at, e.action, e.entity, e.entity_id AS "entityId", e.actor_id AS "actorId", p.display_name AS "actorName", e.before, e.after
      FROM synecc.audit_event e LEFT JOIN synecc.person p ON p.id = e.actor_id
      WHERE ($1::text IS NULL OR e.entity = $1) ORDER BY e.at DESC, e.id DESC LIMIT $2`, [a.entity ?? null, a.limit]);
    return { items: r.rows };
  }));
}
