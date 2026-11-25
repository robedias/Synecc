/**
 * Customer and module isolation suite (AGENTS.md section 3.3).
 * Frozen state: two customers, a Systal team, three people with different grants, one subnet per customer.
 * Runs on PGlite (PostgreSQL compiled to WebAssembly), so it needs no database server.
 */
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { migrate } from "./migrate.js";

const db = new PGlite();
const ids: Record<string, string> = {};

async function asPerson(personId: string | null, sql: string): Promise<string[]> {
  return db.transaction(async tx => {
    await tx.query("SET LOCAL ROLE synecc_app");
    await tx.query("SELECT set_config('synecc.person_id', $1, true)", [personId ?? ""]);
    const res = await tx.query<{ v: string }>(sql);
    return res.rows.map(r => r.v).sort();
  });
}

beforeAll(async () => {
  await migrate(db);
  const one = async (sql: string, params: unknown[] = []) => (await db.query<{ id: string }>(sql, params)).rows[0]!.id;
  ids.acme = await one("INSERT INTO synecc.customer (name, status) VALUES ('Acme', 'active') RETURNING id");
  ids.globex = await one("INSERT INTO synecc.customer (name, status) VALUES ('Globex', 'active') RETURNING id");
  ids.noc = await one("INSERT INTO synecc.team (name) VALUES ('Systal NOC') RETURNING id");
  ids.engineer = await one("INSERT INTO synecc.person (idp_subject, email, display_name) VALUES ('kc-1', 'engineer@systal.example', 'NOC Engineer') RETURNING id");
  ids.dnsOnly = await one("INSERT INTO synecc.person (idp_subject, email, display_name) VALUES ('kc-2', 'dns@systal.example', 'DNS Specialist') RETURNING id");
  ids.customerUser = await one("INSERT INTO synecc.person (idp_subject, email, display_name, home_customer_id) VALUES ('kc-3', 'it@globex.example', 'Globex IT', $1) RETURNING id", [ids.globex]);
  ids.expired = await one("INSERT INTO synecc.person (idp_subject, email, display_name) VALUES ('kc-4', 'former@systal.example', 'Former Member') RETURNING id");
  await db.query("INSERT INTO synecc.team_member (team_id, person_id) VALUES ($1, $2)", [ids.noc, ids.engineer]);
  // Team grant: NOC sees Acme IPAM and DNS.
  await db.query("INSERT INTO synecc.access_grant (customer_id, subject_team_id, role, modules) VALUES ($1, $2, 'operator', '{ipam,dns}')", [ids.acme, ids.noc]);
  // Direct grant: DNS specialist sees Globex DNS only.
  await db.query("INSERT INTO synecc.access_grant (customer_id, subject_person_id, role, modules) VALUES ($1, $2, 'viewer', '{dns}')", [ids.globex, ids.dnsOnly]);
  // Customer staff: Globex IT sees Globex IPAM.
  await db.query("INSERT INTO synecc.access_grant (customer_id, subject_person_id, role, modules) VALUES ($1, $2, 'customer_admin', '{ipam}')", [ids.globex, ids.customerUser]);
  // Expired grant on Acme.
  await db.query("INSERT INTO synecc.access_grant (customer_id, subject_person_id, role, modules, valid_from, valid_to) VALUES ($1, $2, 'viewer', '{ipam}', now() - interval '30 days', now() - interval '1 day')", [ids.acme, ids.expired]);
  await db.query("INSERT INTO synecc.ipam_subnet (customer_id, source, network, name) VALUES ($1, 'infoblox:default', '10.10.0.0/16', 'Acme HQ'), ($2, 'ms-ipam:dc01', '10.10.0.0/16', 'Globex HQ')", [ids.acme, ids.globex]);
});

afterAll(async () => { await db.close(); });

describe("row-level security by customer and module", () => {
  it("a team grant shows only that customer's subnets", async () => {
    expect(await asPerson(ids.engineer!, "SELECT name AS v FROM synecc.ipam_subnet")).toEqual(["Acme HQ"]);
  });

  it("a grant for another module does not open IPAM", async () => {
    expect(await asPerson(ids.dnsOnly!, "SELECT name AS v FROM synecc.ipam_subnet")).toEqual([]);
    // ...but the customer itself is visible because a DNS grant exists.
    expect(await asPerson(ids.dnsOnly!, "SELECT name AS v FROM synecc.customer")).toEqual(["Globex"]);
  });

  it("customer staff see only their own customer", async () => {
    expect(await asPerson(ids.customerUser!, "SELECT name AS v FROM synecc.ipam_subnet")).toEqual(["Globex HQ"]);
    expect(await asPerson(ids.customerUser!, "SELECT name AS v FROM synecc.customer")).toEqual(["Globex"]);
  });

  it("an expired grant gives no access", async () => {
    expect(await asPerson(ids.expired!, "SELECT name AS v FROM synecc.ipam_subnet")).toEqual([]);
  });

  it("no person set means nothing is visible", async () => {
    expect(await asPerson(null, "SELECT name AS v FROM synecc.ipam_subnet")).toEqual([]);
    expect(await asPerson(null, "SELECT name AS v FROM synecc.customer")).toEqual([]);
  });

  it("a person sees only the grants that concern them (directly or through a team)", async () => {
    expect(await asPerson(ids.engineer!, "SELECT array_to_string(modules, ',') AS v FROM synecc.access_grant")).toEqual(["ipam,dns"]);
    expect(await asPerson(ids.dnsOnly!, "SELECT array_to_string(modules, ',') AS v FROM synecc.access_grant")).toEqual(["dns"]);
    expect(await asPerson(null, "SELECT id::text AS v FROM synecc.access_grant")).toEqual([]);
  });

  it("keeps the same CIDR from two platforms as separate rows", async () => {
    const rows = await db.query<{ n: number }>("SELECT count(*)::int AS n FROM synecc.ipam_subnet WHERE network = '10.10.0.0/16'");
    expect(rows.rows[0]?.n).toBe(2);
  });
});
