/** Devices (migration 011): device checks and isolation by the 'devices' module grant. */
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { migrate } from "./migrate.js";

const db = new PGlite();
let cust = "", devUser = "", ipamUser = "";

beforeAll(async () => {
  await migrate(db);
  cust = (await db.query<{ id: string }>("INSERT INTO synecc.customer (name) VALUES ('Acme') RETURNING id")).rows[0]!.id;
  devUser = (await db.query<{ id: string }>("INSERT INTO synecc.person (idp_subject, email, display_name) VALUES ('d', 'd@x.example', 'D') RETURNING id")).rows[0]!.id;
  ipamUser = (await db.query<{ id: string }>("INSERT INTO synecc.person (idp_subject, email, display_name) VALUES ('i', 'i@x.example', 'I') RETURNING id")).rows[0]!.id;
  await db.query("INSERT INTO synecc.access_grant (customer_id, subject_person_id, role, modules) VALUES ($1, $2, 'viewer', '{devices}'), ($1, $3, 'viewer', '{ipam}')", [cust, devUser, ipamUser]);
  await db.query(`INSERT INTO synecc.ipam_address (customer_id, source, ip, kind) VALUES ($1, 'ib', '10.0.7.1', 'ipam')`, [cust]);
  await db.query(`INSERT INTO synecc.dns_record (customer_id, source, name, type, value, ip) VALUES ($1, 'ib', 'rtr01.acme.example', 'A', '10.0.7.1', '10.0.7.1')`, [cust]);
  await db.query(`INSERT INTO synecc.device (customer_id, source, hostname, mgmt_ip, role, status, end_of_life, licence_expiry) VALUES
    ($1, 'disc', 'rtr01.acme.example', '10.0.7.1', 'router', 'up', current_date + 900, current_date + 400),
    ($1, 'disc', 'sw01.acme.example', '10.0.7.2', 'switch', 'down', current_date - 10, current_date + 20),
    ($1, 'disc', 'fw01.acme.example', NULL, 'firewall', 'up', NULL, current_date - 3)`, [cust]);
  await db.query("SELECT synecc.refresh_findings($1)", [cust]);
});

afterAll(async () => { await db.close(); });

const as = (person: string, sql: string) => db.transaction(async tx => {
  await tx.query("SET LOCAL ROLE synecc_app");
  await tx.query("SELECT set_config('synecc.person_id', $1, true)", [person]);
  return (await tx.query<{ v: string }>(sql)).rows.map(r => r.v).sort();
});

describe("device checks", () => {
  it("finds end of support, licences, down devices and missing DNS/IPAM records", async () => {
    const r = (await db.query<{ v: string }>("SELECT code || ' ' || subject AS v FROM synecc.finding WHERE customer_id = $1 AND object_type = 'device' ORDER BY 1", [cust])).rows.map(x => x.v);
    expect(r).toEqual([
      "DEVICE_DOWN sw01.acme.example",
      "DEVICE_END_OF_LIFE sw01.acme.example",
      "DEVICE_NOT_IN_DNS sw01.acme.example",
      "DEVICE_NOT_IN_IPAM sw01.acme.example",
      "LICENCE_EXPIRED fw01.acme.example",
      "LICENCE_EXPIRING sw01.acme.example"
    ]);
  });

  it("devices and their findings need the 'devices' grant", async () => {
    expect(await as(devUser, "SELECT hostname AS v FROM synecc.device")).toEqual(["fw01.acme.example", "rtr01.acme.example", "sw01.acme.example"]);
    expect((await as(devUser, "SELECT code AS v FROM synecc.finding")).length).toBe(6); // device findings only: no DNS grant
    expect(await as(ipamUser, "SELECT hostname AS v FROM synecc.device")).toEqual([]);
    expect(await as(ipamUser, "SELECT code AS v FROM synecc.finding WHERE object_type = 'device'")).toEqual([]);
  });
});
