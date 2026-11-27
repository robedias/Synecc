/** Retention (migration 020): old history goes, the latest import of each source and the audit trail stay. */
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { migrate } from "./migrate.js";

const db = new PGlite();
let cust = "";
beforeAll(async () => {
  await migrate(db);
  cust = (await db.query<{ id: string }>("INSERT INTO synecc.customer (name) VALUES ('Old Co') RETURNING id")).rows[0]!.id;
  const run = async (days: number, status = "succeeded", source = "ib-src") => (await db.query<{ id: string }>(
    "INSERT INTO synecc.import_run (customer_id, source, platform, status, started_at, finished_at) VALUES ($1, $4, 'infoblox-nios', $3, now() - make_interval(days => $2), now() - make_interval(days => $2)) RETURNING id", [cust, days, status, source])).rows[0]!.id;
  await run(800); await run(500); const latestOld = await run(400, "succeeded", "ms-src"); await run(10);
  const sub = "00000000-0000-0000-0000-000000000001";
  await db.query(`INSERT INTO synecc.object_change (customer_id, source, object_type, object_id, natural_key, change, grant_module, at) VALUES
    ($1, 'ib', 'subnet', $2, 'a', 'updated', 'ipam', now() - interval '400 days'), ($1, 'ib', 'subnet', $2, 'b', 'updated', 'ipam', now() - interval '5 days')`, [cust, sub]);
  await db.query(`INSERT INTO synecc.import_error (import_run_id, customer_id, object_type, code, message, at) VALUES ($1, $2, 'network', 'X', 'old', now() - interval '100 days')`, [latestOld, cust]);
  await db.query("INSERT INTO synecc.audit_event (action, entity, entity_id, at) VALUES ('update', 'customer', 'x', now() - interval '5000 days')");
});
afterAll(async () => { await db.close(); });

describe("apply_retention", () => {
  it("removes history past the configured days and keeps the latest run of every source and the audit trail", async () => {
    const r = (await db.query<{ r: Record<string, number> }>("SELECT synecc.apply_retention() AS r")).rows[0]!.r;
    expect(r).toMatchObject({ object_change: 1, import_error: 1, import_run: 2 });
    const runs = (await db.query<{ source: string; d: number }>("SELECT source, extract(day FROM now() - started_at)::int AS d FROM synecc.import_run ORDER BY started_at")).rows;
    expect(runs.map(x => `${x.source}:${x.d}`)).toEqual(["ms-src:400", "ib-src:10"]);
    expect((await db.query("SELECT 1 FROM synecc.audit_event WHERE entity_id = 'x'")).rows.length).toBe(1);
    expect((await db.query<{ v: { removed: Record<string, number> } }>("SELECT value AS v FROM synecc.platform_setting WHERE key = 'state.last_retention'")).rows[0]!.v.removed.object_change).toBe(1);
  });

  it("the application role cannot apply retention or write worker state", async () => {
    await expect(db.transaction(async tx => { await tx.query("SET LOCAL ROLE synecc_app"); await tx.query("SELECT synecc.apply_retention()"); })).rejects.toThrow(/permission denied/);
  });
});
