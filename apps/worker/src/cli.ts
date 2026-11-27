/**
 * Operator command: import an export (or synthetic data) into the inventory of one customer.
 * Runs with the owner connection in DATABASE_URL. Dev environments must use synthetic data only (AGENTS.md).
 *   pnpm run db:seed-demo [--scale 0.5]       full synthetic demo: governance + two platforms per company (Dev only)
 *   pnpm run import:load <customer code> synthetic [--source label]
 *   pnpm run import:load <customer code> microsoft <export folder> [--source label]
 *   pnpm run import:load <customer code> infoblox <file.csv> [--source label]
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import pg from "pg";
import { importInfobloxCsv, importMicrosoftIpam, secretKey, summarise, syntheticSnapshot, type ImportResult } from "@synecc/connectors";
import { evaluateAllAlerts, heartbeat, retentionIfDue, runDueConnectors } from "./scheduler.js";
import { loadSnapshot } from "./load.js";
import { seedDemo } from "./demo-seed.js";

async function seedDemoCommand(args: string[]): Promise<void> {
  if (process.env.SYNECC_ENV !== "dev") throw new Error("The demo dataset is for Dev only: set SYNECC_ENV=dev");
  const i = args.indexOf("--scale");
  const scale = i >= 0 ? Number(args[i + 1]) : 1;
  if (!(scale > 0 && scale <= 5)) throw new Error("--scale must be between 0 and 5");
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set");
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    await client.query("BEGIN");
    const s = await seedDemo(client, { scale, log: m => console.info(m) });
    await client.query("COMMIT");
    await client.query("ANALYZE");
    console.info(`\nDemo loaded: ${s.customers} customers, ${s.teams} teams, ${s.people} people, ${s.grants} grants, ${s.rows.toLocaleString("en-GB")} inventory rows in ${s.seconds} s.`);
  } catch (e) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw e;
  } finally {
    await client.end();
  }
}

/** Long-running worker: every minute, run the connectors that are due (pnpm run worker). */
async function workerCommand(args: string[]): Promise<void> {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set");
  const pool = new pg.Pool({ connectionString: url, max: 4 });
  const key = secretKey();
  const transaction = async <T>(fn: (q: { query<R = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<{ rows: R[] }> }) => Promise<T>): Promise<T> => {
    const c = await pool.connect();
    try {
      await c.query("BEGIN");
      const out = await fn({ query: async <R>(sql: string, params?: unknown[]) => ({ rows: (await c.query(sql, params)).rows as R[] }) });
      await c.query("COMMIT");
      return out;
    } catch (e) { await c.query("ROLLBACK").catch(() => undefined); throw e; } finally { c.release(); }
  };
  const once = args.includes("--once");
  console.info(`SyNECC worker started${once ? " (one pass)" : ", checking connectors every 60 s"}`);
  let lastAlerts = 0;
  for (;;) {
    try { await runDueConnectors({ transaction, key, log: m => console.info(new Date().toISOString(), m) }); }
    catch (e) { console.error(`Scheduler error: ${e instanceof Error ? e.message : String(e)}`); }
    if (once || Date.now() - lastAlerts > 15 * 60000) {
      try { const open = await evaluateAllAlerts({ transaction }); lastAlerts = Date.now(); console.info(new Date().toISOString(), `Alert rules evaluated: ${open} open alerts`); }
      catch (e) { console.error(`Alert evaluation error: ${e instanceof Error ? e.message : String(e)}`); }
    }
    try { const removed = await retentionIfDue({ transaction }); if (removed) console.info(new Date().toISOString(), `Retention applied: ${JSON.stringify(removed)}`); }
    catch (e) { console.error(`Retention error: ${e instanceof Error ? e.message : String(e)}`); }
    try { await heartbeat({ transaction }, { pid: process.pid, once }); } catch (e) { console.error(`Heartbeat error: ${e instanceof Error ? e.message : String(e)}`); }
    if (once) break;
    await new Promise(r => setTimeout(r, 60000));
  }
  await pool.end();
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  if (args[0] === "seed-demo") return seedDemoCommand(args.slice(1));
  if (args[0] === "run") return workerCommand(args.slice(1));
  const sourceFlag = args.indexOf("--source");
  const label = sourceFlag >= 0 ? args[sourceFlag + 1] : undefined;
  const [code, kind, path] = args.filter((_, i) => sourceFlag < 0 || (i !== sourceFlag && i !== sourceFlag + 1));
  if (!code || !kind) throw new Error("Usage: import:load <customer code> synthetic|microsoft <folder>|infoblox <file.csv> [--source label]");
  if (process.env.SYNECC_ENV === "dev" && kind !== "synthetic") throw new Error("Dev uses synthetic data only (AGENTS.md). Load real exports in Staging with anonymised data.");

  let result: ImportResult;
  if (kind === "synthetic") result = syntheticSnapshot({ seed: [...code].reduce((a, c) => a + c.charCodeAt(0), 0) });
  else if (kind === "microsoft" && path) result = importMicrosoftIpam(readdirSync(path).map(name => ({ name, text: readFileSync(join(path, name), "utf8") })));
  else if (kind === "infoblox" && path) result = importInfobloxCsv(readFileSync(path, "utf8"), { file: path.replace(/^.*[\\/]/, "") });
  else throw new Error("Unknown source kind or missing path");

  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set");
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    const customer = (await client.query<{ id: string }>("SELECT id FROM synecc.customer WHERE code = $1", [code.toUpperCase()])).rows[0];
    if (!customer) throw new Error(`No customer with code ${code}`);
    await client.query("BEGIN");
    const summary = await loadSnapshot(client, { customerId: customer.id, source: label ?? `${result.snapshot.platform}:${kind === "synthetic" ? "synthetic" : "file"}`, result });
    await client.query("COMMIT");
    console.info(summarise(result));
    console.info(`\nLoaded into customer ${code.toUpperCase()} (import run ${summary.runId}).`);
  } catch (e) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw e;
  } finally {
    await client.end();
  }
}

main().catch((e: unknown) => { console.error(`Failed: ${e instanceof Error ? e.message : String(e)}`); process.exit(1); });
