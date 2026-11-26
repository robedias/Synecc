/**
 * Demo data through the real load + correlation (migration 016): every injected site, DHCP option and lease
 * scenario is detected exactly, and the correlation ties networks, devices, ranges, options and leases to sites.
 */
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { migrate } from "@synecc/db";
import { DEMO_COMPANIES, demoCompanySnapshots } from "@synecc/connectors";
import { loadSnapshot } from "./load.js";

const db = new PGlite();
let cust = "";
const sources = demoCompanySnapshots(DEMO_COMPANIES[4]!, { seed: 11, scale: 0.4 }); // Tailspin Toys, 20 sites
const injected = Object.fromEntries(sources[0]!.result.issues.map(i => [i.code.replace("SCENARIO_", ""), i.count ?? 0]));

beforeAll(async () => {
  await migrate(db);
  cust = (await db.query<{ id: string }>("INSERT INTO synecc.customer (name) VALUES ('Tailspin Toys') RETURNING id")).rows[0]!.id;
  for (const [i, s] of sources.entries()) {
    await db.transaction(tx => loadSnapshot(tx, { customerId: cust, source: s.source, result: s.result, skipDerived: i < sources.length - 1 }));
  }
}, 240000);

afterAll(async () => { await db.close(); });

const count = async (sql: string) => (await db.query<{ n: number }>(sql, [cust])).rows[0]!.n;

describe("demo sites and DHCP", () => {
  it("builds one site per demo site and ties every site network, device, range and option to one", async () => {
    expect(await count("SELECT count(*)::int AS n FROM synecc.site WHERE customer_id = $1")).toBe(20);
    expect(await count("SELECT count(*)::int AS n FROM synecc.site WHERE customer_id = $1 AND (region IS NULL OR country IS NULL OR city IS NULL)")).toBe(0);
    expect(await count("SELECT count(*)::int AS n FROM synecc.ipam_subnet WHERE customer_id = $1 AND kind = 'network' AND site_id IS NULL")).toBe(injected.NETWORK_WITHOUT_SITE);
    expect(await count("SELECT count(*)::int AS n FROM synecc.device WHERE customer_id = $1 AND site_id IS NULL")).toBe(0);
    expect(await count("SELECT count(*)::int AS n FROM synecc.ddi_range WHERE customer_id = $1 AND site_id IS NULL")).toBe(0);
    expect(await count("SELECT count(*)::int AS n FROM synecc.dhcp_option WHERE customer_id = $1 AND level = 'network' AND site_id IS NULL")).toBe(0);
    expect(await count("SELECT count(*)::int AS n FROM synecc.dhcp_lease WHERE customer_id = $1")).toBeGreaterThan(500);
    expect(await count("SELECT count(*)::int AS n FROM synecc.vlan WHERE customer_id = $1")).toBeGreaterThan(200);
  });

  it("finds at least every planted full DHCP pool", async () => {
    expect(await count("SELECT count(*)::int AS n FROM synecc.finding WHERE customer_id = $1 AND code = 'DHCP_RANGE_FULL'")).toBeGreaterThanOrEqual(injected.DHCP_RANGE_FULL ?? 0);
  });

  it("stores servers with failover, IP spaces, the daily utilisation snapshot and outcome counts", async () => {
    expect(await count("SELECT count(*)::int AS n FROM synecc.ddi_server WHERE customer_id = $1 AND failover_partner IS NOT NULL")).toBe(4);
    expect(await count("SELECT count(*)::int AS n FROM synecc.ip_space WHERE customer_id = $1 AND canonical_space_id IS NOT NULL")).toBeGreaterThan(0);
    expect(await count("SELECT count(*)::int AS n FROM synecc.utilisation_snapshot WHERE customer_id = $1 AND day = current_date AND object_type = 'customer'")).toBe(1);
    expect(await count("SELECT count(*)::int AS n FROM synecc.import_run WHERE customer_id = $1 AND (counts -> 'subnet' ->> 'created')::int > 0")).toBeGreaterThan(0);
  });

  it.each(["SITE_ATTRIBUTE_CONFLICT", "NETWORK_WITHOUT_SITE", "DEVICE_SITE_MISMATCH", "DHCP_ROUTER_OUTSIDE_SUBNET", "DHCP_LEASE_CONFLICT", "DNS_RECORD_STALE", "DHCP_OPTION_DRIFT", "DHCP_FAILOVER_DEGRADED", "CMDB_NAME_MISMATCH", "CMDB_OUTSIDE_SUBNETS", "CMDB_NOT_IN_IPAM"])(
    "finds exactly the injected %s", async code => {
      expect(await db.query<{ n: number }>("SELECT count(*)::int AS n FROM synecc.finding WHERE customer_id = $1 AND code = $2", [cust, code]).then(r => r.rows[0]!.n)).toBe(injected[code] ?? 0);
    });
});
