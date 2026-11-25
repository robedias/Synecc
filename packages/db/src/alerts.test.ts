/** Alerts (migration 015): rules open deduplicated alerts, auto-resolve, acknowledge/resolve by granted people only. */
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { migrate } from "./migrate.js";

const db = new PGlite();
let cust = "", other = "", ops = "", outsider = "", subnet = "";

const as = <T>(person: string, sql: string, params: unknown[] = []) => db.transaction(async tx => {
  await tx.query("SET LOCAL ROLE synecc_app");
  await tx.query("SELECT set_config('synecc.person_id', $1, true)", [person]);
  return (await tx.query<T>(sql, params)).rows;
});
const open = async () => (await db.query<{ v: string }>("SELECT title AS v FROM synecc.alert WHERE customer_id = $1 AND status <> 'resolved' ORDER BY title", [cust])).rows.map(r => r.v);

beforeAll(async () => {
  await migrate(db);
  const one = async (sql: string, p: unknown[] = []) => (await db.query<{ id: string }>(sql, p)).rows[0]!.id;
  cust = await one("INSERT INTO synecc.customer (name) VALUES ('Acme') RETURNING id");
  other = await one("INSERT INTO synecc.customer (name) VALUES ('Globex') RETURNING id");
  ops = await one("INSERT INTO synecc.person (idp_subject, email, display_name) VALUES ('o', 'o@x.example', 'Ops') RETURNING id");
  outsider = await one("INSERT INTO synecc.person (idp_subject, email, display_name) VALUES ('x', 'x@x.example', 'Outsider') RETURNING id");
  await db.query("INSERT INTO synecc.access_grant (customer_id, subject_person_id, role, modules) VALUES ($1, $2, 'operator', '{alerts,ipam}'), ($3, $4, 'operator', '{alerts}')", [cust, ops, other, outsider]);
  subnet = await one("INSERT INTO synecc.ipam_subnet (customer_id, source, network, name, used_addresses) VALUES ($1, 'ib', '10.0.0.0/29', 'Tiny', 6) RETURNING id", [cust]);
  await db.query("INSERT INTO synecc.finding (customer_id, code, severity, catalog_ref, grant_module, object_type, subject, detail) VALUES ($1, 'IP_CONFLICT', 'critical', 'M05.4', 'ipam', 'address', '10.0.0.5', 'two MACs')", [cust]);
  await db.query("INSERT INTO synecc.connector (customer_id, name, kind, last_status, last_message) VALUES ($1, 'Grid', 'infoblox-wapi', 'failed', 'HTTP 401')", [cust]);
  await db.query("INSERT INTO synecc.import_run (customer_id, source, platform, status, finished_at) VALUES ($1, 'ms:old', 'microsoft-ipam', 'succeeded', now() - interval '3 days')", [cust]);
});

afterAll(async () => { await db.close(); });

describe("alert rules", () => {
  it("the default rules open one alert per condition", async () => {
    await db.query("SELECT synecc.evaluate_alerts($1)", [cust]);
    expect(await open()).toEqual(["Connector failed: Grid", "Data not refreshed: ms:old", "IP_CONFLICT: 10.0.0.5", "Subnet 10.0.0.0/29 at 100%"]);
  });

  it("re-evaluating does not duplicate alerts", async () => {
    await db.query("SELECT synecc.evaluate_alerts($1)", [cust]);
    expect((await open()).length).toBe(4);
  });

  it("resolves automatically when the condition disappears", async () => {
    await db.query("UPDATE synecc.connector SET last_status = 'succeeded'");
    await db.query("UPDATE synecc.ipam_subnet SET used_addresses = 2 WHERE id = $1", [subnet]);
    await db.query("SELECT synecc.evaluate_alerts($1)", [cust]);
    expect(await open()).toEqual(["Data not refreshed: ms:old", "IP_CONFLICT: 10.0.0.5"]);
    const auto = (await db.query<{ n: number }>("SELECT count(*)::int AS n FROM synecc.alert WHERE status = 'resolved' AND resolved_by IS NULL")).rows[0]?.n;
    expect(auto).toBe(2);
  });
});

describe("alert feed access", () => {
  it("granted people see and update alerts; others neither see nor touch them", async () => {
    expect((await as<{ title: string }>(ops, "SELECT title FROM synecc.alert WHERE status <> 'resolved'")).length).toBe(2);
    expect(await as(outsider, "SELECT title FROM synecc.alert")).toEqual([]);
    const id = (await db.query<{ id: string }>("SELECT id FROM synecc.alert WHERE title LIKE 'IP_CONFLICT%'")).rows[0]!.id;
    await expect(as(outsider, "SELECT synecc.update_alert($1, 'resolved', 'not mine')", [id])).rejects.toThrow(/not found/);
    await as(ops, "SELECT synecc.update_alert($1, 'acknowledged', 'Checking with the site team')", [id]);
    const a = (await db.query<{ status: string; comment: string; acknowledged_by: string }>("SELECT status, comment, acknowledged_by FROM synecc.alert WHERE id = $1", [id])).rows[0];
    expect(a).toEqual({ status: "acknowledged", comment: "Checking with the site team", acknowledged_by: ops });
  });

  it("the application role cannot write alerts directly", async () => {
    await expect(as(ops, "DELETE FROM synecc.alert")).rejects.toThrow(/permission denied/);
  });
});
