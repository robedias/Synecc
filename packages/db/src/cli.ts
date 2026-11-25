/**
 * Apply pending SQL migrations to the database in DATABASE_URL (Dev: the Docker Compose PostgreSQL).
 * Usage: pnpm run db:migrate   (reads .env at the repository root through Node's --env-file)
 */
import pg from "pg";
import { migrate, type SqlClient } from "./migrate.js";

async function main(): Promise<void> {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set");
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    const sql: SqlClient = {
      exec: text => client.query(text),
      query: async <T>(text: string, params?: unknown[]) => ({ rows: (await client.query(text, params)).rows as T[] }),
    };
    const applied = await migrate(sql);
    console.info(applied.length ? `Applied: ${applied.join(", ")}` : "Database is up to date");
  } finally {
    await client.end();
  }
}

main().catch((err: unknown) => {
  // Print the message only: connection strings and stack traces stay out of the console.
  console.error(`Migration failed: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
