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
    } else if (command === "capacity-snapshot") {
      // M24.1: counts and sizes for the Build Panel Capacity tab. Counts only; Dev holds synthetic data.
      const tables = (await client.query<{ name: string; oid: number }>(
        "SELECT c.relname AS name, c.oid FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'synecc' AND c.relkind = 'r' ORDER BY 1")).rows;
      const out: { table: string; rows: number; bytes: number; indexBytes: number }[] = [];
      for (const t of tables) {
        const r = await client.query<{ n: string; b: string; i: string }>(`SELECT (SELECT count(*) FROM synecc.${t.name.replace(/[^a-z_]/g, "")}) AS n, pg_total_relation_size($1::oid) AS b, pg_indexes_size($1::oid) AS i`, [t.oid]);
        out.push({ table: t.name, rows: Number(r.rows[0]?.n ?? 0), bytes: Number(r.rows[0]?.b ?? 0), indexBytes: Number(r.rows[0]?.i ?? 0) });
      }
      const perCompany = (await client.query<{ code: string | null; name: string; t: string; n: string }>(`
        SELECT c.code, c.name, x.t, x.n FROM synecc.customer c JOIN (
          SELECT customer_id, 'ipam_subnet' AS t, count(*) AS n FROM synecc.ipam_subnet GROUP BY 1
          UNION ALL SELECT customer_id, 'ddi_range', count(*) FROM synecc.ddi_range GROUP BY 1
          UNION ALL SELECT customer_id, 'ipam_address', count(*) FROM synecc.ipam_address GROUP BY 1
          UNION ALL SELECT customer_id, 'dns_record', count(*) FROM synecc.dns_record GROUP BY 1
          UNION ALL SELECT customer_id, 'dns_zone', count(*) FROM synecc.dns_zone GROUP BY 1
          UNION ALL SELECT customer_id, 'import_run', count(*) FROM synecc.import_run GROUP BY 1
          UNION ALL SELECT customer_id, 'access_grant', count(*) FROM synecc.access_grant GROUP BY 1) x ON x.customer_id = c.id
        ORDER BY c.name`)).rows;
      const companies = new Map<string, { code: string | null; name: string; counts: Record<string, number> }>();
      for (const r of perCompany) {
        const c = companies.get(r.name) ?? { code: r.code, name: r.name, counts: {} };
        c.counts[r.t] = Number(r.n);
        companies.set(r.name, c);
      }
      const snapshot = { generatedAt: new Date().toISOString(), environment: process.env.SYNECC_ENV === "dev" ? "Dev (synthetic data)" : process.env.SYNECC_ENV ?? "unknown", tables: out, companies: [...companies.values()] };
      const json = JSON.stringify(snapshot);
      const { writeFileSync } = await import("node:fs");
      writeFileSync(new URL("../../../docs/panel/capacity.json", import.meta.url), json + "\n", "utf8");
      writeFileSync(new URL("../../../docs/panel/capacity.js", import.meta.url), `window.SYNECC_CAPACITY = ${json};\n`, "utf8");
      console.info(`Capacity snapshot: ${out.length} tables, ${out.reduce((n, t) => n + t.rows, 0).toLocaleString("en-GB")} records, ${companies.size} companies -> docs/panel/capacity.json`);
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
