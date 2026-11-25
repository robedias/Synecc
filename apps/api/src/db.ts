/**
 * Database access for request handlers. Every request runs in its own transaction as role synecc_app,
 * with synecc.person_id set to the signed-in person, so PostgreSQL row-level security decides what is visible.
 * Handlers never see a connection that bypasses RLS.
 */
import pg from "pg";
import type { Identity } from "./auth.js";

export interface Queryable {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<{ rows: T[]; rowCount: number }>;
}

export interface Database {
  /** Runs fn inside a transaction scoped to the person behind the identity (created on first sign-in). */
  withPerson<T>(identity: Identity, fn: (q: Queryable, personId: string) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

/** Shared steps for any driver: drop privileges, map the identity to a person, scope the transaction. */
export async function enterPersonScope(q: Queryable, identity: Identity): Promise<string> {
  await q.query("SET LOCAL ROLE synecc_app");
  const res = await q.query<{ id: string }>("SELECT synecc.ensure_person($1, $2, $3, $4) AS id",
    [identity.subject, identity.email ?? `${identity.subject}@unknown.invalid`, identity.name ?? "", identity.emailVerified]);
  const id = res.rows[0]?.id;
  if (!id) throw new Error("Could not resolve the signed-in person");
  await q.query("SELECT set_config('synecc.person_id', $1, true)", [id]);
  return id;
}

export function pgDatabase(connectionString: string): Database {
  const pool = new pg.Pool({ connectionString, max: 10, statement_timeout: 15000 });
  return {
    async withPerson(identity, fn) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const q: Queryable = { query: async (sql, params) => { const r = await client.query(sql, params); return { rows: r.rows, rowCount: r.rowCount ?? 0 }; } };
        const personId = await enterPersonScope(q, identity);
        const out = await fn(q, personId);
        await client.query("COMMIT");
        return out;
      } catch (e) {
        await client.query("ROLLBACK").catch(() => undefined);
        throw e;
      } finally {
        client.release();
      }
    },
    close: () => pool.end()
  };
}
