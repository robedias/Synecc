/**
 * Import loading on PGlite with the real migrations: replace-per-source, PTR address derivation, and
 * customer + module isolation of the inventory tables (AGENTS.md section 3.3).
 */
import { readdirSync, readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { migrate } from "@synecc/db";
import { importInfobloxCsv, importMicrosoftIpam } from "@synecc/connectors";
import { loadSnapshot } from "./load.js";

const db = new PGlite();
const ids: Record<string, string> = {};
const fixtures = new URL("../../../packages/connectors/fixtures/", import.meta.url);
const ms = () => importMicrosoftIpam(readdirSync(new URL("microsoft/", fixtures)).map(name => ({ name, text: readFileSync(new URL(`microsoft/${name}`, fixtures), "utf8") })));
const ib = () => importInfobloxCsv(readFileSync(new URL("infoblox/nios-export.csv", fixtures), "utf8"), { file: "nios-export.csv" });

async function as(person: string, sql: string, params: unknown[] = []): Promise<string[]> {
  return db.transaction(async tx => {
    await tx.query("SET LOCAL ROLE synecc_app");
    await tx.query("SELECT set_config('synecc.person_id', $1, true)", [person]);
    return (await tx.query<{ v: string }>(sql, params)).rows.map(r => r.v).sort();
  });
}

beforeAll(async () => {
  await migrate(db);
  const one = async (sql: string, p: unknown[] = []) => (await db.query<{ id: string }>(sql, p)).rows[0]!.id;
  ids.acme = await one("INSERT INTO synecc.customer (name) VALUES ('Acme') RETURNING id");
  ids.globex = await one("INSERT INTO synecc.customer (name) VALUES ('Globex') RETURNING id");
  ids.ipamUser = await one("INSERT INTO synecc.person (idp_subject, email, display_name) VALUES ('a', 'ipam@x.example', 'IPAM') RETURNING id");
  ids.dnsUser = await one("INSERT INTO synecc.person (idp_subject, email, display_name) VALUES ('b', 'dns@x.example', 'DNS') RETURNING id");
  await db.query("INSERT INTO synecc.access_grant (customer_id, subject_person_id, role, modules) VALUES ($1, $2, 'viewer', '{ipam}'), ($1, $3, 'viewer', '{dns}')", [ids.acme, ids.ipamUser, ids.dnsUser]);
  await db.transaction(tx => loadSnapshot(tx, { customerId: ids.acme!, source: "microsoft-ipam:acme", result: ms() }));
  await db.transaction(tx => loadSnapshot(tx, { customerId: ids.globex!, source: "infoblox-nios:globex", result: ib() }));
});

afterAll(async () => { await db.close(); });

describe("loadSnapshot", () => {
  it("stores subnets, ranges, addresses, records and zones, with an import run", async () => {
    const counts = (await db.query<Record<string, number>>(`SELECT
      (SELECT count(*)::int FROM synecc.ipam_subnet WHERE customer_id = $1) AS subnets,
      (SELECT count(*)::int FROM synecc.ddi_range WHERE customer_id = $1) AS ranges,
      (SELECT count(*)::int FROM synecc.ipam_address WHERE customer_id = $1) AS addresses,
      (SELECT count(*)::int FROM synecc.dns_record WHERE customer_id = $1) AS records,
      (SELECT count(*)::int FROM synecc.dns_zone WHERE customer_id = $1) AS zones,
      (SELECT status FROM synecc.import_run WHERE customer_id = $1) AS status`, [ids.acme])).rows[0];
    expect(counts).toEqual({ subnets: 3, ranges: 1, addresses: 2, records: 3, zones: 2, status: "succeeded" });
  });

  it("derives the address a PTR owner name stands for", async () => {
    const r = await db.query<{ ip: string }>("SELECT host(ip) AS ip FROM synecc.dns_record WHERE customer_id = $1 AND type = 'PTR'", [ids.acme]);
    expect(r.rows.map(x => x.ip)).toEqual(["10.20.24.10"]);
  });

  it("replaces the previous snapshot of the same source instead of duplicating it", async () => {
    await db.transaction(tx => loadSnapshot(tx, { customerId: ids.acme!, source: "microsoft-ipam:acme", result: ms() }));
    const n = await db.query<{ n: number; runs: number }>("SELECT (SELECT count(*)::int FROM synecc.ipam_subnet WHERE customer_id = $1) AS n, (SELECT count(*)::int FROM synecc.import_run WHERE customer_id = $1) AS runs", [ids.acme]);
    expect(n.rows[0]).toEqual({ n: 3, runs: 2 });
  });

  it("rejects an unsafe source label", async () => {
    await expect(db.transaction(tx => loadSnapshot(tx, { customerId: ids.acme!, source: "x'; drop", result: ms() }))).rejects.toThrow(/Invalid source/);
  });
});

describe("inventory isolation by customer and module", () => {
  it("an IPAM grant shows that customer's subnets and addresses, but no DNS", async () => {
    expect(await as(ids.ipamUser!, "SELECT network::text AS v FROM synecc.ipam_subnet")).toEqual(["10.20.0.0/16", "10.20.24.0/23", "192.0.2.0/29"]);
    expect((await as(ids.ipamUser!, "SELECT host(ip) AS v FROM synecc.ipam_address")).length).toBe(2);
    expect(await as(ids.ipamUser!, "SELECT name AS v FROM synecc.dns_record")).toEqual([]);
  });

  it("a DNS grant shows records and zones, but no IPAM and no DHCP ranges", async () => {
    expect((await as(ids.dnsUser!, "SELECT name AS v FROM synecc.dns_record")).length).toBe(3);
    expect(await as(ids.dnsUser!, "SELECT network::text AS v FROM synecc.ipam_subnet")).toEqual([]);
    expect(await as(ids.dnsUser!, "SELECT host(start_ip) AS v FROM synecc.ddi_range")).toEqual([]);
  });

  it("nobody sees another customer's inventory", async () => {
    expect(await as(ids.ipamUser!, "SELECT network::text AS v FROM synecc.ipam_subnet WHERE customer_id = $1", [ids.globex])).toEqual([]);
    expect(await as(ids.dnsUser!, "SELECT name AS v FROM synecc.dns_record WHERE customer_id = $1", [ids.globex])).toEqual([]);
  });

  it("the application role cannot write inventory", async () => {
    await expect(as(ids.ipamUser!, "DELETE FROM synecc.ipam_subnet RETURNING id::text AS v")).rejects.toThrow(/permission denied/);
  });
});
