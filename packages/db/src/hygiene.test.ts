/** Hygiene checks (migrations 006-008): one frozen case per check, stored findings, and module isolation of findings. */
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { migrate } from "./migrate.js";

const db = new PGlite();
let cust = "", ipamUser = "";

beforeAll(async () => {
  await migrate(db);
  cust = (await db.query<{ id: string }>("INSERT INTO synecc.customer (name) VALUES ('Acme') RETURNING id")).rows[0]!.id;
  ipamUser = (await db.query<{ id: string }>("INSERT INTO synecc.person (idp_subject, email, display_name) VALUES ('u', 'u@x.example', 'U') RETURNING id")).rows[0]!.id;
  await db.query("INSERT INTO synecc.access_grant (customer_id, subject_person_id, role, modules) VALUES ($1, $2, 'viewer', '{ipam}')", [cust, ipamUser]);
  const q = (sql: string) => db.query(sql.replaceAll("$C", `'${cust}'`));
  await q(`INSERT INTO synecc.ipam_subnet (customer_id, source, kind, network, name, attributes) VALUES
    ($C, 'ib', 'network', '10.1.0.0/24', 'dup', '{"Site": "HQ"}'), ($C, 'ms', 'network', '10.1.0.0/24', 'dup', '{"Site": "HQ"}'),
    ($C, 'ib', 'network', '10.2.0.0/23', 'outer', '{"Site": "HQ"}'), ($C, 'ib', 'network', '10.2.0.0/24', 'inner', '{"Site": "HQ"}'),
    ($C, 'ib', 'network', '10.3.0.0/30', 'full', '{"Site": "HQ"}'), ($C, 'ib', 'network', '10.4.0.0/24', 'empty', '{"Site": "HQ"}'),
    ($C, 'ib', 'network', '2001:db8:1::/64', 'v6', '{"Site": "HQ"}')`);
  await q(`INSERT INTO synecc.ipam_address (customer_id, source, ip, kind, mac) VALUES
    ($C, 'ib', '10.1.0.5', 'ipam', 'aa:aa:aa:aa:aa:01'), ($C, 'ms', '10.1.0.5', 'ipam', 'aa:aa:aa:aa:aa:02'),
    ($C, 'ib', '10.1.0.6', 'ipam', 'bb:bb:bb:bb:bb:01'), ($C, 'ib', '10.1.0.7', 'ipam', 'bb:bb:bb:bb:bb:01'),
    ($C, 'ib', '10.3.0.1', 'ipam', NULL), ($C, 'ib', '10.3.0.2', 'ipam', NULL),
    ($C, 'ib', '10.2.1.60', 'fixed', NULL), ($C, 'ib', '2001:db8:1::10', 'ipam', NULL)`);
  await q(`INSERT INTO synecc.ddi_range (customer_id, source, kind, start_ip, end_ip, name) VALUES
    ($C, 'ib', 'dhcp', '10.2.1.50', '10.2.1.100', 'pool'), ($C, 'ib', 'dhcp', '10.2.1.90', '10.2.1.120', 'old pool'),
    ($C, 'ib', 'dhcp', '10.4.0.200', '10.4.1.20', 'crosses')`);
  await q(`INSERT INTO synecc.dns_zone (customer_id, source, fqdn, kind, signed) VALUES
    ($C, 'ib', 'acme.example', 'authoritative', false), ($C, 'ib', 'empty.acme.example', 'authoritative', NULL)`);
  await q(`INSERT INTO synecc.dns_record (customer_id, source, name, type, value, ip, zone) VALUES
    ($C, 'ib', 'a.acme.example', 'A', '10.1.0.6', '10.1.0.6', 'acme.example'),
    ($C, 'ib', '6.0.1.10.in-addr.arpa', 'PTR', 'a.acme.example', '10.1.0.6', NULL),
    ($C, 'ib', 'b.acme.example', 'A', '10.1.0.7', '10.1.0.7', 'acme.example'),
    ($C, 'ib', 'old.acme.example', 'A', '192.0.2.10', '192.0.2.10', 'acme.example'),
    ($C, 'ib', 'www.acme.example', 'CNAME', 'gone.acme.example', NULL, 'acme.example'),
    ($C, 'ib', 'ext.acme.example', 'CNAME', 'cdn.other.example', NULL, 'acme.example')`);
  await db.query("SELECT synecc.refresh_subnet_usage($1), synecc.refresh_sites($1), synecc.refresh_findings($1)", [cust]);
});

afterAll(async () => { await db.close(); });

describe("hygiene checks", () => {
  const found = async () => (await db.query<{ code: string; subject: string }>("SELECT code, subject FROM synecc.finding WHERE customer_id = $1 ORDER BY code, subject", [cust])).rows.map(r => `${r.code} ${r.subject}`);

  it("finds every planted problem and nothing else", async () => {
    expect(await found()).toEqual([
      "A_WITHOUT_PTR b.acme.example", "A_WITHOUT_PTR old.acme.example",
      "CNAME_DANGLING www.acme.example",
      "DHCP_RANGE_OUTSIDE_SUBNET 10.4.0.200 - 10.4.1.20",
      "DHCP_RANGE_OVERLAP 10.2.1.90 - 10.2.1.120",
      "DUPLICATE_MAC bb:bb:bb:bb:bb:01",
      "DUPLICATE_SUBNET_ACROSS_SOURCES 10.1.0.0/24",
      "FIXED_IN_DHCP_POOL 10.2.1.60",
      "IPV6_NO_DNS 2001:db8:1::/64",
      "IP_CONFLICT 10.1.0.5",
      "NESTED_NETWORK 10.2.0.0/24",
      "OUTSIDE_SUBNETS old.acme.example",
      "SUBNET_FULL 10.3.0.0/30",
      "SUBNET_UNUSED 10.2.0.0/24", "SUBNET_UNUSED 10.4.0.0/24",
      "ZONE_EMPTY empty.acme.example",
      "ZONE_UNSIGNED_PUBLIC acme.example"
    ]);
  });

  it("stores usage per subnet", async () => {
    const r = await db.query<{ network: string; used: number }>("SELECT network::text AS network, used_addresses AS used FROM synecc.ipam_subnet WHERE customer_id = $1 AND source = 'ib' ORDER BY network", [cust]);
    expect(r.rows.map(x => `${x.network}=${x.used}`)).toEqual(["10.1.0.0/24=3", "10.2.0.0/23=1", "10.2.0.0/24=0", "10.3.0.0/30=2", "10.4.0.0/24=0", "2001:db8:1::/64=1"]);
  });

  it("a person with only IPAM access sees IPAM findings, not DNS or DHCP ones", async () => {
    const codes = await db.transaction(async tx => {
      await tx.query("SET LOCAL ROLE synecc_app");
      await tx.query("SELECT set_config('synecc.person_id', $1, true)", [ipamUser]);
      return (await tx.query<{ code: string }>("SELECT DISTINCT code FROM synecc.finding ORDER BY 1")).rows.map(r => r.code);
    });
    expect(codes).toEqual(["DUPLICATE_MAC", "DUPLICATE_SUBNET_ACROSS_SOURCES", "FIXED_IN_DHCP_POOL", "IPV6_NO_DNS", "IP_CONFLICT", "NESTED_NETWORK", "SUBNET_FULL", "SUBNET_UNUSED"]);
  });

  it("the application role cannot refresh findings", async () => {
    await expect(db.transaction(async tx => {
      await tx.query("SET LOCAL ROLE synecc_app");
      await tx.query("SELECT synecc.refresh_findings($1)", [cust]);
    })).rejects.toThrow(/permission denied/);
  });
});
