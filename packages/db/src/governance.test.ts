/**
 * Governance management rules (migration 002): who can change customers, teams, people and grants,
 * first sign-in linking, and the append-only audit trail. Frozen state on PGlite.
 */
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { migrate } from "./migrate.js";

const db = new PGlite();
const ids: Record<string, string> = {};

type Tx = Parameters<Parameters<PGlite["transaction"]>[0]>[0];
function as<T>(personId: string | null, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return db.transaction(async tx => {
    await tx.query("SET LOCAL ROLE synecc_app");
    await tx.query("SELECT set_config('synecc.person_id', $1, true)", [personId ?? ""]);
    return fn(tx);
  });
}
const col = async (tx: Tx, sql: string, params: unknown[] = []) => (await tx.query<{ v: string }>(sql, params)).rows.map(r => r.v).sort();

beforeAll(async () => {
  await migrate(db);
  const one = async (sql: string, params: unknown[] = []) => (await db.query<{ id: string }>(sql, params)).rows[0]!.id;
  ids.acme = await one("INSERT INTO synecc.customer (name, code, status) VALUES ('Acme', 'ACME', 'active') RETURNING id");
  ids.admin = await one("INSERT INTO synecc.person (idp_subject, email, display_name, is_platform_admin) VALUES ('kc-admin', 'admin@systal.example', 'Admin', true) RETURNING id");
  ids.analyst = await one("INSERT INTO synecc.person (idp_subject, email, display_name) VALUES ('kc-analyst', 'analyst@systal.example', 'Analyst') RETURNING id");
  ids.team = await one("INSERT INTO synecc.team (name) VALUES ('NOC') RETURNING id");
  ids.other = await one("INSERT INTO synecc.team (name) VALUES ('Security') RETURNING id");
  await db.query("INSERT INTO synecc.team_member (team_id, person_id) VALUES ($1, $2)", [ids.team, ids.analyst]);
});

afterAll(async () => { await db.close(); });

describe("governance management", () => {
  it("an administrator sees every customer, team and person without needing a grant", async () => {
    const r = await as(ids.admin!, async tx => [await col(tx, "SELECT name AS v FROM synecc.customer"), await col(tx, "SELECT name AS v FROM synecc.team"), (await col(tx, "SELECT email AS v FROM synecc.person")).length]);
    expect(r).toEqual([["Acme"], ["NOC", "Security"], 2]);
  });

  it("...but being an administrator does not open customer DDI data", async () => {
    await db.query("INSERT INTO synecc.ipam_subnet (customer_id, source, network) VALUES ($1, 'x', '10.0.0.0/8')", [ids.acme]);
    expect(await as(ids.admin!, tx => col(tx, "SELECT network::text AS v FROM synecc.ipam_subnet"))).toEqual([]);
  });

  it("a non-administrator sees only their own person row and their own teams", async () => {
    const r = await as(ids.analyst!, async tx => [await col(tx, "SELECT email AS v FROM synecc.person"), await col(tx, "SELECT name AS v FROM synecc.team")]);
    expect(r).toEqual([["analyst@systal.example"], ["NOC"]]);
  });

  it("a non-administrator cannot create, change or delete governance records", async () => {
    await expect(as(ids.analyst!, tx => tx.query("INSERT INTO synecc.customer (name) VALUES ('Rogue')"))).rejects.toThrow(/row-level security/);
    await expect(as(ids.analyst!, tx => tx.query("INSERT INTO synecc.access_grant (customer_id, subject_person_id, role, modules) VALUES ($1, $2, 'viewer', '{ipam}')", [ids.acme, ids.analyst]))).rejects.toThrow(/row-level security/);
    const updated = await as(ids.analyst!, async tx => (await tx.query("UPDATE synecc.team SET name = 'Hacked' WHERE id = $1", [ids.team])).affectedRows);
    expect(updated).toBe(0);
    const promoted = await as(ids.analyst!, async tx => (await tx.query("UPDATE synecc.person SET is_platform_admin = true WHERE id = $1", [ids.analyst])).affectedRows);
    expect(promoted).toBe(0);
  });

  it("an administrator creates a grant and the analyst then sees the customer", async () => {
    await as(ids.admin!, tx => tx.query("INSERT INTO synecc.access_grant (customer_id, subject_team_id, role, modules) VALUES ($1, $2, 'viewer', '{ipam}')", [ids.acme, ids.team]));
    expect(await as(ids.analyst!, tx => col(tx, "SELECT name AS v FROM synecc.customer"))).toEqual(["Acme"]);
    expect(await as(ids.analyst!, tx => col(tx, "SELECT network::text AS v FROM synecc.ipam_subnet"))).toEqual(["10.0.0.0/8"]);
  });

  it("the identity link is never typed in by an administrator", async () => {
    await expect(as(ids.admin!, tx => tx.query("INSERT INTO synecc.person (idp_subject, email, display_name) VALUES ('kc-analyst-2', 'x@systal.example', 'X')"))).rejects.toThrow(/row-level security/);
    await expect(as(ids.admin!, tx => tx.query("UPDATE synecc.person SET idp_subject = 'kc-admin' WHERE id = $1", [ids.analyst]))).rejects.toThrow(/permission denied/);
  });

  it("first sign-in links a pre-registered person only when the email is verified", async () => {
    await as(ids.admin!, tx => tx.query("INSERT INTO synecc.person (idp_subject, email, display_name) VALUES ('pending:new@systal.example', 'new@systal.example', 'New Starter')"));
    const unverified = await as(null, async tx => (await tx.query<{ id: string }>("SELECT synecc.ensure_person('kc-evil', 'new@systal.example', 'Evil', false) AS id")).rows[0]!.id);
    const verified = await as(null, async tx => (await tx.query<{ id: string }>("SELECT synecc.ensure_person('kc-new', 'NEW@systal.example', 'New', true) AS id")).rows[0]!.id);
    const again = await as(null, async tx => (await tx.query<{ id: string }>("SELECT synecc.ensure_person('kc-new', 'new@systal.example', 'New', true) AS id")).rows[0]!.id);
    const row = (await db.query<{ idp_subject: string; display_name: string }>("SELECT idp_subject, display_name FROM synecc.person WHERE id = $1", [verified])).rows[0];
    expect(unverified).not.toBe(verified);
    expect(again).toBe(verified);
    expect(row).toEqual({ idp_subject: "kc-new", display_name: "New Starter" });
  });

  it("every change is audited with its actor, and only administrators can read the audit", async () => {
    await as(ids.admin!, tx => tx.query("UPDATE synecc.team SET description = 'Network operations' WHERE id = $1", [ids.team]));
    const audit = await as(ids.admin!, async tx => (await tx.query<{ actor_id: string; action: string; before: { description: string }; after: { description: string } }>(
      "SELECT actor_id, action, before, after FROM synecc.audit_event WHERE entity = 'team' AND entity_id = $1 AND action = 'update'", [ids.team])).rows);
    expect(audit).toHaveLength(1);
    expect([audit[0]?.actor_id, audit[0]?.before.description, audit[0]?.after.description]).toEqual([ids.admin, "", "Network operations"]);
    expect(await as(ids.analyst!, tx => col(tx, "SELECT entity AS v FROM synecc.audit_event"))).toEqual([]);
  });

  it("nobody can edit or delete the audit trail", async () => {
    await expect(as(ids.admin!, tx => tx.query("DELETE FROM synecc.audit_event"))).rejects.toThrow(/permission denied/);
    await expect(as(ids.admin!, tx => tx.query("UPDATE synecc.audit_event SET action = 'insert'"))).rejects.toThrow(/permission denied/);
  });

  it("an administrator cannot delete their own person record", async () => {
    const n = await as(ids.admin!, async tx => (await tx.query("DELETE FROM synecc.person WHERE id = $1", [ids.admin])).affectedRows);
    expect(n).toBe(0);
  });
});
