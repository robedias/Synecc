/** Capacity report (M24): counts per company respecting module grants; table inventory for administrators; catalogue coverage. */
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { migrate } from "./migrate.js";

const db = new PGlite();
const ids: Record<string, string> = {};

async function as<T>(person: string, sql: string): Promise<T[]> {
  return db.transaction(async tx => {
    await tx.query("SET LOCAL ROLE synecc_app");
    await tx.query("SELECT set_config('synecc.person_id', $1, true)", [person]);
    return (await tx.query<T>(sql)).rows;
  });
}

beforeAll(async () => {
  await migrate(db);
  const one = async (sql: string, p: unknown[] = []) => (await db.query<{ id: string }>(sql, p)).rows[0]!.id;
  ids.acme = await one("INSERT INTO synecc.customer (name, code) VALUES ('Acme', 'ACME') RETURNING id");
  ids.globex = await one("INSERT INTO synecc.customer (name, code) VALUES ('Globex', 'GLBX') RETURNING id");
  ids.admin = await one("INSERT INTO synecc.person (idp_subject, email, display_name, is_platform_admin) VALUES ('a', 'admin@x.example', 'Admin', true) RETURNING id");
  ids.eng = await one("INSERT INTO synecc.person (idp_subject, email, display_name) VALUES ('e', 'eng@x.example', 'Engineer') RETURNING id");
  await db.query("INSERT INTO synecc.access_grant (customer_id, subject_person_id, role, modules) VALUES ($1, $2, 'viewer', '{ipam}')", [ids.acme, ids.eng]);
  await db.query("INSERT INTO synecc.ipam_subnet (customer_id, source, network) VALUES ($1, 'x', '10.0.0.0/24'), ($1, 'x', '2001:db8::/64'), ($2, 'x', '10.0.0.0/24')", [ids.acme, ids.globex]);
  await db.query("INSERT INTO synecc.dns_record (customer_id, source, name, type, value) VALUES ($1, 'x', 'a.example', 'A', '10.0.0.1')", [ids.acme]);
});

afterAll(async () => { await db.close(); });

describe("capacity report", () => {
  it("administrators see every company with every metric", async () => {
    const rows = await as<{ code: string; metrics: Record<string, number> }>(ids.admin!, "SELECT code, metrics FROM synecc.capacity_report()");
    expect(rows.map(r => r.code)).toEqual(["ACME", "GLBX"]);
    expect(rows[0]!.metrics).toMatchObject({ subnets_v4: 1, subnets_v6: 1, dns_records: 1, dns_a: 1, grants_active: 1 });
  });

  it("others see only granted companies, and only the metrics of granted modules", async () => {
    const rows = await as<{ code: string; metrics: Record<string, number> }>(ids.eng!, "SELECT code, metrics FROM synecc.capacity_report()");
    expect(rows.map(r => r.code)).toEqual(["ACME"]);
    expect(rows[0]!.metrics.subnets_v4).toBe(1);
    expect(rows[0]!.metrics.dns_records).toBeUndefined();
    expect(rows[0]!.metrics.grants_active).toBeUndefined();
  });

  it("table inventory is for administrators only", async () => {
    const rows = await as<{ table_name: string; row_count: string }>(ids.admin!, "SELECT table_name, row_count FROM synecc.table_inventory()");
    expect(rows.find(r => r.table_name === "ipam_subnet")?.row_count).toBe(3);
    await expect(as(ids.eng!, "SELECT * FROM synecc.table_inventory()")).rejects.toThrow(/administrators only/);
  });

  it("every table in the schema is documented in the module catalogue (M24.1)", async () => {
    const catalog = JSON.parse(readFileSync(new URL("../../../docs/catalog/synecc-catalog.json", import.meta.url), "utf8")) as { tables: { table: string }[] };
    const documented = new Set(catalog.tables.map(t => t.table));
    const actual = (await db.query<{ t: string }>("SELECT relname AS t FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'synecc' AND relkind = 'r'")).rows.map(r => r.t);
    expect(actual.filter(t => !documented.has(t))).toEqual([]);
  });
});
