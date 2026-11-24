/**
 * Minimal, ordered SQL migration runner. Works with any client that can execute a SQL string
 * (node-postgres in Dev/Prod, PGlite in tests). Applied migrations are recorded in synecc_migrations.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export interface SqlClient {
  exec(sql: string): Promise<unknown>;
  query<T>(sql: string, params?: unknown[]): Promise<{ rows: T[] }>;
}

export const MIGRATIONS_DIR = fileURLToPath(new URL("../migrations", import.meta.url));

export function listMigrations(dir = MIGRATIONS_DIR): { name: string; sql: string }[] {
  return readdirSync(dir)
    .filter(f => /^\d{3}_[a-z0-9_]+\.sql$/.test(f))
    .sort()
    .map(name => ({ name, sql: readFileSync(join(dir, name), "utf8") }));
}

export async function migrate(client: SqlClient, dir = MIGRATIONS_DIR): Promise<string[]> {
  await client.exec("CREATE TABLE IF NOT EXISTS synecc_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())");
  const done = new Set((await client.query<{ name: string }>("SELECT name FROM synecc_migrations")).rows.map(r => r.name));
  const applied: string[] = [];
  for (const m of listMigrations(dir)) {
    if (done.has(m.name)) continue;
    await client.exec(`BEGIN;\n${m.sql}\nINSERT INTO synecc_migrations (name) VALUES ('${m.name}');\nCOMMIT;`);
    applied.push(m.name);
  }
  return applied;
}
