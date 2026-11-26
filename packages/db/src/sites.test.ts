/**
 * Sites, attributes, VLANs, DHCP options and leases (migration 016): frozen input state -> correlated output state,
 * the new checks, per-customer attribute names, and isolation by customer and module.
 */
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { migrate } from "./migrate.js";

const db = new PGlite();
let acme = "", other = "", ipamUser = "", dhcpUser = "", devUser = "";

const person = async (sub: string) => (await db.query<{ id: string }>("INSERT INTO synecc.person (idp_subject, email, display_name) VALUES ($1, $1 || '@x.example', $1) RETURNING id", [sub])).rows[0]!.id;

beforeAll(async () => {
  await migrate(db);
  acme = (await db.query<{ id: string }>("INSERT INTO synecc.customer (name) VALUES ('Acme') RETURNING id")).rows[0]!.id;
  other = (await db.query<{ id: string }>("INSERT INTO synecc.customer (name) VALUES ('Other') RETURNING id")).rows[0]!.id;
  ipamUser = await person("ipam"); dhcpUser = await person("dhcp"); devUser = await person("dev");
  await db.query(`INSERT INTO synecc.access_grant (customer_id, subject_person_id, role, modules) VALUES
    ($1, $2, 'viewer', '{ipam}'), ($1, $3, 'viewer', '{dhcp}'), ($1, $4, 'viewer', '{devices}')`, [acme, ipamUser, dhcpUser, devUser]);
  const q = (sql: string, c = acme) => db.query(sql.replaceAll("$C", `'${c}'`));
  // Infoblox: full location on the site container, networks only carry site/building/role. Microsoft: other names.
  await q(`INSERT INTO synecc.ipam_subnet (customer_id, source, kind, network, name, vlan, attributes) VALUES
    ($C, 'ib', 'container', '10.1.0.0/16', 'London block', NULL, '{"Region":"EMEA","Country":"GB","State":"England","City":"London","Site":"Site 001","Site_Address":"1 High Street, London"}'),
    ($C, 'ib', 'network', '10.1.0.0/24', 'Users', '110', '{"Site":"Site 001","Building_ID":"B1","Role":"Users"}'),
    ($C, 'ib', 'network', '10.1.7.0/27', 'Management', '170', '{"Role":"Management"}'),
    ($C, 'ib', 'network', '10.1.9.0/24', 'Odd one', '190', '{"Country":"IE"}'),
    ($C, 'ms', 'container', '10.2.0.0/16', 'Porto block', NULL, '{"Geo":"EMEA","SiteName":"SITE-002","CountryCode":"PT","City":"Porto"}'),
    ($C, 'ms', 'network', '10.2.0.0/24', 'Users', '110', '{"SiteName":"site_002"}'),
    ($C, 'ib', 'network', '100.64.0.0/24', 'Lab', NULL, '{}')`);
  await q(`INSERT INTO synecc.ddi_range (customer_id, source, kind, start_ip, end_ip, name) VALUES ($C, 'ib', 'dhcp', '10.1.0.100', '10.1.0.200', 'Users pool')`);
  await q(`INSERT INTO synecc.ipam_address (customer_id, source, ip, kind, mac, hostname) VALUES ($C, 'ib', '10.1.0.120', 'reservation', 'aa:aa:aa:aa:aa:01', 'printer1')`);
  await q(`INSERT INTO synecc.dhcp_option (customer_id, source, level, network, target, code, name, value) VALUES
    ($C, 'ib', 'network', '10.1.0.0/24', '10.1.0.0/24', 3, 'routers', '10.1.0.1'),
    ($C, 'ms', 'network', '10.2.0.0/24', '10.2.0.0/24', 3, 'routers', '10.9.9.1'),
    ($C, 'ib', 'server', NULL, 'ib-dhcp-01', 6, 'domain-name-servers', '10.0.0.53')`);
  await q(`INSERT INTO synecc.dhcp_lease (customer_id, source, ip, mac, hostname, state) VALUES
    ($C, 'ib', '10.1.0.150', 'cc:cc:cc:cc:cc:01', 'laptop1', 'active'),
    ($C, 'ib', '10.1.0.120', 'dd:dd:dd:dd:dd:01', 'intruder', 'active'),
    ($C, 'ib', '10.1.0.121', 'ee:ee:ee:ee:ee:01', 'old', 'expired')`);
  const dev = (await q(`INSERT INTO synecc.device (customer_id, source, hostname, mgmt_ip, role, site, attributes) VALUES
    ($C, 'disc', 'rtr01', '10.1.7.1', 'router', NULL, '{}'),
    ($C, 'disc', 'sw01', '10.1.7.2', 'switch', 'Site 001', '{"Country":"GB"}'),
    ($C, 'disc', 'sw02', '10.1.7.3', 'switch', 'Site 002', '{}') RETURNING id`)).rows as { id: string }[];
  await q(`INSERT INTO synecc.device_interface (customer_id, device_id, name, vlan) VALUES ($C, '${dev[1]!.id}', 'Gi1/0/1', '110'), ($C, '${dev[1]!.id}', 'Gi1/0/2', '120')`);
  // The other customer: one site, must never leak.
  await q(`INSERT INTO synecc.ipam_subnet (customer_id, source, kind, network, name, attributes) VALUES ($C, 'ib', 'network', '10.1.0.0/24', 'Secret', '{"Site":"Hidden HQ"}')`, other);
  await q(`INSERT INTO synecc.dhcp_lease (customer_id, source, ip, state) VALUES ($C, 'ib', '10.1.0.150', 'active')`, other);
  for (const c of [acme, other]) await db.query("SELECT synecc.refresh_subnet_usage($1), synecc.refresh_sites($1), synecc.refresh_findings($1)", [c]);
});

afterAll(async () => { await db.close(); });

const rows = async <T>(sql: string, params: unknown[] = [acme]) => (await db.query<T>(sql, params)).rows;
const as = (who: string, sql: string) => db.transaction(async tx => {
  await tx.query("SET LOCAL ROLE synecc_app");
  await tx.query("SELECT set_config('synecc.person_id', $1, true)", [who]);
  return (await tx.query<{ v: string }>(sql)).rows.map(r => String(r.v)).sort();
});

describe("site correlation", () => {
  it("builds one site per folded name with the most common value of each level and keeps differences as conflicts", async () => {
    const s = await rows<{ name: string; region: string; country: string; state: string | null; city: string; address: string | null; buildings: string[]; conflicts: Record<string, string[]> }>(
      "SELECT name, region, country, state, city, address, buildings, conflicts FROM synecc.site WHERE customer_id = $1 ORDER BY key");
    expect(s.map(x => x.name)).toEqual(["Site 001", expect.stringMatching(/^(SITE-002|site_002)$/)]);
    expect(s[0]).toMatchObject({ region: "EMEA", country: "GB", state: "England", city: "London", address: "1 High Street, London", buildings: ["B1"] });
    expect(s[0]!.conflicts.country?.sort()).toEqual(["GB", "IE"]);
    expect(s[1]).toMatchObject({ region: "EMEA", country: "PT", city: "Porto", conflicts: {} });
  });

  it("networks inherit missing levels from the closest container; networks outside every site stay unassigned", async () => {
    const n = await rows<{ network: string; site: string | null; city: string | null; building: string | null }>(
      `SELECT s.network::text AS network, t.name AS site, s.location->>'city' AS city, s.location->>'building' AS building
         FROM synecc.ipam_subnet s LEFT JOIN synecc.site t ON t.id = s.site_id WHERE s.customer_id = $1 AND s.kind = 'network' ORDER BY s.network`);
    expect(n.map(x => `${x.network} ${x.site ?? "-"} ${x.city ?? "-"} ${x.building ?? "-"}`)).toEqual([
      "10.1.0.0/24 Site 001 London B1", "10.1.7.0/27 Site 001 London -", "10.1.9.0/24 Site 001 London -",
      expect.stringMatching(/^10\.2\.0\.0\/24 (SITE-002|site_002) Porto -$/), "100.64.0.0/24 - - -"]);
  });

  it("devices take their own site, else the site of their management subnet; ranges, options and leases follow their subnet", async () => {
    const d = await rows<{ v: string }>(`SELECT d.hostname || '=' || coalesce(t.name, '-') AS v FROM synecc.device d LEFT JOIN synecc.site t ON t.id = d.site_id WHERE d.customer_id = $1 ORDER BY 1`);
    expect(d.map(x => x.v)).toEqual(["rtr01=Site 001", "sw01=Site 001", expect.stringMatching(/^sw02=(SITE-002|site_002)$/)]);
    const site1 = (await rows<{ id: string }>("SELECT id FROM synecc.site WHERE customer_id = $1 AND key = 'site001'"))[0]!.id;
    expect((await rows<{ n: number }>("SELECT count(*)::int AS n FROM synecc.ddi_range WHERE site_id = $1", [site1]))[0]!.n).toBe(1);
    expect((await rows<{ n: number }>("SELECT count(*)::int AS n FROM synecc.dhcp_lease WHERE site_id = $1 AND range_id IS NOT NULL", [site1]))[0]!.n).toBe(3);
    expect((await rows<{ v: string }>("SELECT level || ':' || coalesce(site_id::text, 'none') AS v FROM synecc.dhcp_option WHERE customer_id = $1 AND code = 6"))[0]!.v).toBe("server:none");
  });

  it("rebuilds VLANs per site from subnets and interfaces", async () => {
    const v = await rows<{ v: string }>(`SELECT coalesce(t.key, '-') || '/' || v.vlan_id || ' s' || v.subnets || ' i' || v.interfaces AS v
      FROM synecc.vlan v LEFT JOIN synecc.site t ON t.id = v.site_id WHERE v.customer_id = $1 ORDER BY 1`);
    expect(v.map(x => x.v)).toEqual(["site001/110 s1 i1", "site001/120 s0 i1", "site001/170 s1 i0", "site001/190 s1 i0", "site002/110 s1 i0"]);
  });

  it("raises the site, option and lease checks", async () => {
    const f = await rows<{ v: string }>(`SELECT code || ' ' || subject AS v FROM synecc.finding WHERE customer_id = $1
      AND code IN ('SITE_ATTRIBUTE_CONFLICT', 'NETWORK_WITHOUT_SITE', 'DEVICE_SITE_MISMATCH', 'DHCP_ROUTER_OUTSIDE_SUBNET', 'DHCP_LEASE_CONFLICT') ORDER BY 1`);
    expect(f.map(x => x.v)).toEqual([
      "DEVICE_SITE_MISMATCH sw02", "DHCP_LEASE_CONFLICT 10.1.0.120", "DHCP_ROUTER_OUTSIDE_SUBNET 10.2.0.0/24",
      "NETWORK_WITHOUT_SITE 100.64.0.0/24", "SITE_ATTRIBUTE_CONFLICT Site 001"]);
  });

  it("per-customer attribute names replace the defaults and the next refresh applies them", async () => {
    await db.query("INSERT INTO synecc.location_attribute (customer_id, attribute, level, priority) VALUES ($1, 'Role', 'building', 5)", [acme]);
    await db.query("SELECT synecc.refresh_sites($1)", [acme]);
    const b = await rows<{ v: string }>("SELECT buildings::text AS v FROM synecc.site WHERE customer_id = $1 AND key = 'site001'");
    expect(b[0]!.v).toBe("{Management,Users}");
    await db.query("DELETE FROM synecc.location_attribute WHERE customer_id = $1", [acme]);
    await db.query("SELECT synecc.refresh_sites($1)", [acme]);
  });
});

describe("isolation", () => {
  it("sites are visible with IPAM, DHCP or Devices access, and only for granted customers", async () => {
    for (const u of [ipamUser, dhcpUser, devUser]) expect((await as(u, "SELECT key AS v FROM synecc.site"))).toEqual(["site001", "site002"]);
  });

  it("DHCP options and leases need the DHCP grant", async () => {
    expect((await as(dhcpUser, "SELECT host(ip) AS v FROM synecc.dhcp_lease")).length).toBe(3);
    expect((await as(dhcpUser, "SELECT code AS v FROM synecc.dhcp_option")).length).toBe(3);
    expect(await as(ipamUser, "SELECT host(ip) AS v FROM synecc.dhcp_lease")).toEqual([]);
    expect(await as(devUser, "SELECT code AS v FROM synecc.dhcp_option")).toEqual([]);
    expect(await as(ipamUser, "SELECT code AS v FROM synecc.finding WHERE object_type IN ('lease', 'option')")).toEqual([]);
  });

  it("VLANs need IPAM or Devices; a DHCP-only person sees none", async () => {
    expect((await as(ipamUser, "SELECT vlan_id AS v FROM synecc.vlan")).length).toBe(5);
    expect(await as(dhcpUser, "SELECT vlan_id AS v FROM synecc.vlan")).toEqual([]);
  });

  it("only administrators change attribute names; the application role cannot run the correlation", async () => {
    await expect(db.transaction(async tx => {
      await tx.query("SET LOCAL ROLE synecc_app");
      await tx.query("SELECT set_config('synecc.person_id', $1, true)", [ipamUser]);
      await tx.query("INSERT INTO synecc.location_attribute (attribute, level) VALUES ('Planet', 'region')");
    })).rejects.toThrow(/row-level security/);
    await expect(db.transaction(async tx => {
      await tx.query("SET LOCAL ROLE synecc_app");
      await tx.query("SELECT synecc.refresh_sites($1)", [acme]);
    })).rejects.toThrow(/permission denied/);
  });
});

describe("sign-in audit", () => {
  it("records one sign-in per session for the caller only, and refuses other actions", async () => {
    const call = (action: string, sid: string) => db.transaction(async tx => {
      await tx.query("SET LOCAL ROLE synecc_app");
      await tx.query("SELECT set_config('synecc.person_id', $1, true)", [ipamUser]);
      return (await tx.query<{ ok: boolean }>("SELECT synecc.audit_session($1, $2) AS ok", [action, sid])).rows[0]!.ok;
    });
    expect(await call("sign_in", "session-abc-123")).toBe(true);
    expect(await call("sign_in", "session-abc-123")).toBe(false);
    expect(await call("sign_out", "session-abc-123")).toBe(true);
    expect(await call("delete", "session-abc-123")).toBe(false);
    expect(await call("sign_in", "x';--")).toBe(false);
    const ev = await rows<{ v: string }>("SELECT action || ':' || actor_id AS v FROM synecc.audit_event WHERE entity = 'session' ORDER BY id", []);
    expect(ev.map(e => e.v)).toEqual([`sign_in:${ipamUser}`, `sign_out:${ipamUser}`]);
  });
});
