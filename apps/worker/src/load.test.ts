/**
 * Import loading on PGlite with the real migrations: replace-per-source, PTR address derivation, and
 * customer + module isolation of the inventory tables (AGENTS.md section 3.3).
 */
import { readdirSync, readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { migrate } from "@synecc/db";
import { importInfobloxCsv, importMicrosoftIpam } from "@synecc/connectors";
import { emptySnapshot, type ImportResult } from "@synecc/connectors";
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
    // The fixture has one broken row out of a handful (over 2%): the run is partial and removes nothing.
    expect(counts).toEqual({ subnets: 3, ranges: 1, addresses: 2, records: 3, zones: 2, status: "partial" });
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

describe("stable identity (upsert on natural keys)", () => {
  const snap = (networks: string[], opts: Partial<ImportResult> = {}): ImportResult => {
    const s = emptySnapshot("infoblox-nios");
    const ref = { file: "t", line: 1 };
    for (const n of networks) s.subnets.push({ network: n, kind: "network", name: `net ${n}`, attributes: { Site: "HQ" }, ref });
    s.records.push({ name: "a.x.example", type: "A", value: "10.9.0.5", servers: [], ref });
    return { snapshot: s, stats: { t: { read: networks.length + 1, imported: networks.length + 1, merged: 0, skipped: 0 } }, issues: [], ...opts };
  };
  const ids = async () => Object.fromEntries((await db.query<{ network: string; id: string }>("SELECT network::text AS network, id FROM synecc.ipam_subnet WHERE customer_id = $1 AND source = 'infoblox-nios:stable'", [ids0.c])).rows.map(r => [r.network, r.id]));
  const ids0: { c: string } = { c: "" };

  it("keeps ids across runs, counts outcomes and logs changes", async () => {
    ids0.c = (await db.query<{ id: string }>("INSERT INTO synecc.customer (name) VALUES ('Stable') RETURNING id")).rows[0]!.id;
    const first = await db.transaction(tx => loadSnapshot(tx, { customerId: ids0.c, source: "infoblox-nios:stable", result: snap(["10.9.0.0/24", "10.9.1.0/24"]) }));
    expect(first.status).toBe("succeeded");
    expect(first.counts.subnet).toEqual({ created: 2, updated: 0, unchanged: 0, deleted: 0 });
    const before = await ids();
    const changed = snap(["10.9.0.0/24", "10.9.1.0/24"]);
    changed.snapshot.subnets[1]!.name = "renamed";
    const second = await db.transaction(tx => loadSnapshot(tx, { customerId: ids0.c, source: "infoblox-nios:stable", result: changed }));
    expect(second.counts.subnet).toEqual({ created: 0, updated: 1, unchanged: 1, deleted: 0 });
    expect(await ids()).toEqual(before);
    const log = (await db.query<{ v: string }>("SELECT change || ' ' || natural_key AS v FROM synecc.object_change WHERE customer_id = $1 ORDER BY id", [ids0.c])).rows.map(r => r.v);
    expect(log).toEqual(["updated |10.9.1.0/24"]); // the first load of a source logs no creations
  });

  it("removes what disappeared only after a complete run with few errors", async () => {
    const before = await ids();
    const incomplete = await db.transaction(tx => loadSnapshot(tx, { customerId: ids0.c, source: "infoblox-nios:stable", result: snap(["10.9.0.0/24"], { complete: false }) }));
    expect(incomplete).toMatchObject({ status: "partial", deletionsSkipped: true });
    const errors = snap(["10.9.0.0/24"]);
    errors.issues.push({ severity: "error", code: "INVALID_VALUE", message: "broken", ref: { file: "wapi:network", line: 2 }, raw: { network: "10.9.999.0/24" } });
    const failing = await db.transaction(tx => loadSnapshot(tx, { customerId: ids0.c, source: "infoblox-nios:stable", result: errors }));
    expect(failing).toMatchObject({ status: "partial", deletionsSkipped: true, failed: 1 });
    expect((await db.query<{ raw: { network: string } }>("SELECT raw FROM synecc.import_error WHERE import_run_id = $1", [failing.runId])).rows[0]!.raw).toEqual({ network: "10.9.999.0/24" });
    expect(Object.keys(await ids()).sort()).toEqual(["10.9.0.0/24", "10.9.1.0/24"]);
    const incremental = await db.transaction(tx => loadSnapshot(tx, { customerId: ids0.c, source: "infoblox-nios:stable", result: snap([], { mode: "incremental" }) }));
    expect(incremental.status).toBe("succeeded");
    expect(Object.keys(await ids()).sort()).toEqual(["10.9.0.0/24", "10.9.1.0/24"]);
    const complete = await db.transaction(tx => loadSnapshot(tx, { customerId: ids0.c, source: "infoblox-nios:stable", result: snap(["10.9.0.0/24"]) }));
    expect(complete.counts.subnet).toMatchObject({ unchanged: 1, deleted: 1 });
    expect(await ids()).toEqual({ "10.9.0.0/24": before["10.9.0.0/24"] });
    const last = (await db.query<{ v: string }>("SELECT change || ' ' || object_type || ' ' || natural_key AS v FROM synecc.object_change WHERE customer_id = $1 ORDER BY id DESC LIMIT 1", [ids0.c])).rows[0]!.v;
    expect(last).toBe("deleted subnet |10.9.1.0/24");
  });

  it("a finding keeps its id and first-seen time across imports, and moves to the history when fixed", async () => {
    const first = (await db.query<{ id: string; first: string }>("SELECT id, first_seen_at::text AS first FROM synecc.finding WHERE customer_id = $1 AND code = 'A_WITHOUT_PTR'", [ids0.c])).rows[0]!;
    await db.transaction(tx => loadSnapshot(tx, { customerId: ids0.c, source: "infoblox-nios:stable", result: snap(["10.9.0.0/24"]) }));
    expect((await db.query<{ id: string; first: string }>("SELECT id, first_seen_at::text AS first FROM synecc.finding WHERE customer_id = $1 AND code = 'A_WITHOUT_PTR'", [ids0.c])).rows[0]).toEqual(first);
    const fixed = snap(["10.9.0.0/24"]);
    fixed.snapshot.records.push({ name: "5.0.9.10.in-addr.arpa", type: "PTR", value: "a.x.example", servers: [], ref: { file: "t", line: 3 } });
    await db.transaction(tx => loadSnapshot(tx, { customerId: ids0.c, source: "infoblox-nios:stable", result: fixed }));
    expect((await db.query("SELECT 1 FROM synecc.finding WHERE customer_id = $1 AND code = 'A_WITHOUT_PTR'", [ids0.c])).rows).toEqual([]);
    expect((await db.query<{ code: string }>("SELECT code FROM synecc.finding_history WHERE customer_id = $1", [ids0.c])).rows.map(r => r.code)).toContain("A_WITHOUT_PTR");
  });
});