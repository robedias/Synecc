/**
 * Database operator commands (run with the owner connection in DATABASE_URL; never exposed through the API).
 *   pnpm run db:migrate                  apply pending migrations
 *   pnpm run db:make-admin <email>       make a person a platform administrator (pre-registers them if needed)
 *   pnpm run db:seed-dev                 load the synthetic Dev seed (refuses to run unless SYNECC_ENV=dev)
 */
import { readFileSync } from "node:fs";
import pg from "pg";
import { migrate, type SqlClient } from "./migrate.js";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

async function main(): Promise<void> {
  const [command = "migrate", arg] = process.argv.slice(2);
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set");
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    const sql: SqlClient = {
      exec: text => client.query(text),
      query: async <T>(text: string, params?: unknown[]) => ({ rows: (await client.query(text, params)).rows as T[] })
    };
    if (command === "migrate") {
      const applied = await migrate(sql);
      console.info(applied.length ? `Applied: ${applied.join(", ")}` : "Database is up to date");
    } else if (command === "make-admin") {
      const email = (arg ?? "").trim().toLowerCase();
      if (!EMAIL.test(email)) throw new Error("Usage: pnpm run db:make-admin <email>");
      const r = await client.query(
        `INSERT INTO synecc.person (idp_subject, email, display_name, is_platform_admin)
         VALUES ('pending:' || $1, $1, $1, true)
         ON CONFLICT (email) DO UPDATE SET is_platform_admin = true, status = 'active', updated_at = now()
         RETURNING (xmax = 0) AS created`, [email]);
      console.info(r.rows[0]?.created ? `${email} pre-registered as platform administrator (linked at first sign-in)` : `${email} is now a platform administrator`);
    } else if (command === "seed-dev") {
      if (process.env.SYNECC_ENV !== "dev") throw new Error("Refusing to seed: set SYNECC_ENV=dev (synthetic data, Dev only)");
      await client.query(readFileSync(new URL("../seeds/dev.sql", import.meta.url), "utf8"));
      console.info("Synthetic Dev seed loaded");
    } else {
      throw new Error(`Unknown command ${command}`);
    }
  } finally {
    await client.end();
  }
}

main().catch((err: unknown) => {
  // Message only: connection strings and stack traces stay out of the console.
  console.error(`Failed: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
