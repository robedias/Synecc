/** Sites and DHCP API on PGlite with demo data: the location tree, one site, leases, options, attribute names, isolation. */
import { PGlite } from "@electric-sql/pglite";
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from "jose";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { migrate } from "@synecc/db";
import { DEMO_COMPANIES, demoCompanySnapshots } from "@synecc/connectors";
import { loadSnapshot } from "@synecc/worker";
import { buildApp } from "./app.js";
import { oidcVerifier } from "./auth.js";
import { enterPersonScope, type Database, type Queryable } from "./db.js";

const ISSUER = "http://keycloak.test/realms/synecc";
const pg = new PGlite();
const ids: Record<string, string> = {};
let app: FastifyInstance;
let sign: (sub: string, sid?: string) => Promise<string>;

const database: Database = {
  withPerson: (identity, fn) => pg.transaction(async tx => {
    const q: Queryable = { query: async (sql, params) => { const r = await tx.query<never>(sql, params); return { rows: r.rows, rowCount: r.affectedRows ?? r.rows.length }; } };
    return fn(q, await enterPersonScope(q, identity));
  }),
  close: () => pg.close()
};

beforeAll(async () => {
  await migrate(pg);
  const one = async (sql: string, p: unknown[] = []) => (await pg.query<{ id: string }>(sql, p)).rows[0]!.id;
  ids.acme = await one("INSERT INTO synecc.customer (name) VALUES ('Tailspin') RETURNING id");
  ids.other = await one("INSERT INTO synecc.customer (name) VALUES ('Other') RETURNING id");
  const all = await one("INSERT INTO synecc.person (idp_subject, email, display_name) VALUES ('kc-all', 'all@x.example', 'All') RETURNING id");
  const ipam = await one("INSERT INTO synecc.person (idp_subject, email, display_name) VALUES ('kc-ipam', 'ipam@x.example', 'IPAM only') RETURNING id");
  await one("INSERT INTO synecc.person (idp_subject, email, display_name, is_platform_admin) VALUES ('kc-admin', 'admin@x.example', 'Admin', true) RETURNING id");
  const op = await one("INSERT INTO synecc.person (idp_subject, email, display_name) VALUES ('kc-op', 'op@x.example', 'Operator') RETURNING id");
  await pg.query("INSERT INTO synecc.access_grant (customer_id, subject_person_id, role, modules) VALUES ($1, $2, 'viewer', '{ipam,dhcp,devices,dns}'), ($1, $3, 'viewer', '{ipam}'), ($1, $4, 'operator', '{ipam,dhcp,dns,devices}')", [ids.acme, all, ipam, op]);
  const sources = demoCompanySnapshots(DEMO_COMPANIES[4]!, { seed: 5, scale: 0.1 }); // 5 sites
  for (const [i, s] of sources.entries()) await pg.transaction(tx => loadSnapshot(tx, { customerId: ids.acme!, source: s.source, result: s.result, skipDerived: i < sources.length - 1 }));
  const other = demoCompanySnapshots(DEMO_COMPANIES[7]!, { seed: 5, scale: 0.05 });
  for (const [i, s] of other.entries()) await pg.transaction(tx => loadSnapshot(tx, { customerId: ids.other!, source: s.source, result: s.result, skipDerived: i < other.length - 1 }));
  ids.otherSite = (await pg.query<{ id: string }>("SELECT id FROM synecc.site WHERE customer_id = $1 LIMIT 1", [ids.other])).rows[0]!.id;

  const { publicKey, privateKey } = await generateKeyPair("RS256");
  const jwk = { ...(await exportJWK(publicKey)), kid: "k", alg: "RS256" };
  sign = (sub, sid) => new SignJWT({ email: `${sub}@x.example`, email_verified: true, ...(sid ? { sid } : {}) }).setProtectedHeader({ alg: "RS256", kid: "k" })
    .setIssuer(ISSUER).setAudience("synecc-api").setSubject(sub).setIssuedAt().setExpirationTime("5m").sign(privateKey);
  app = await buildApp({ verifyToken: oidcVerifier({ issuer: ISSUER, audience: "synecc-api", keys: createLocalJWKSet({ keys: [jwk] }) }), db: database, rateLimitPerMinute: 10000 });
}, 240000);

afterAll(async () => { await app.close(); await pg.close(); });

const call = async (sub: string, method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE", url: string, payload?: unknown, sid?: string) =>
  app.inject({ method, url, headers: { authorization: `Bearer ${await sign(sub, sid)}` }, ...(payload === undefined ? {} : { payload: payload as object }) });

describe("sites API", () => {
  it("lists the sites with location and counts", async () => {
    const body = (await call("kc-all", "GET", `/api/v1/customers/${ids.acme}/sites`)).json();
    expect(body.items).toHaveLength(5);
    expect(body.items[0]).toMatchObject({ region: expect.any(String), country: expect.any(String), city: expect.any(String) });
    expect(body.items.every((s: { networks: number; devices: number; leases: number }) => s.networks > 0 && s.devices > 0 && s.leases > 0)).toBe(true);
    expect(body.unassigned.networks).toBeGreaterThan(0); // demo lab networks
  });

  it("opens one site with networks, VLANs, DHCP, devices and interfaces", async () => {
    const list = (await call("kc-all", "GET", `/api/v1/customers/${ids.acme}/sites`)).json().items as { id: string }[];
    const s = (await call("kc-all", "GET", `/api/v1/customers/${ids.acme}/sites/${list[0]!.id}`)).json();
    for (const k of ["networks", "vlans", "ranges", "options", "reserved", "leases", "devices", "interfaces"]) expect(s[k].length, k).toBeGreaterThan(0);
    const none = (await call("kc-all", "GET", `/api/v1/customers/${ids.acme}/sites/none`)).json();
    expect(none.networks.map((n: { name: string }) => n.name)).toEqual(expect.arrayContaining(["Lab 1", "Lab 2"]));
  });

  it("an IPAM-only person sees networks and VLANs of a site but no DHCP or devices", async () => {
    const list = (await call("kc-ipam", "GET", `/api/v1/customers/${ids.acme}/sites`)).json().items as { id: string; leases: number; devices: number }[];
    expect(list.every(s => s.leases === 0 && s.devices === 0)).toBe(true);
    const s = (await call("kc-ipam", "GET", `/api/v1/customers/${ids.acme}/sites/${list[0]!.id}`)).json();
    expect(s.networks.length).toBeGreaterThan(0);
    expect(s.vlans.length).toBeGreaterThan(0);
    for (const k of ["ranges", "options", "leases", "devices", "interfaces"]) expect(s[k], k).toEqual([]);
    expect((await call("kc-ipam", "GET", `/api/v1/customers/${ids.acme}/dhcp/leases`)).statusCode).toBe(403);
  });

  it("another customer's site is not found, whatever the id (IDOR)", async () => {
    expect((await call("kc-all", "GET", `/api/v1/customers/${ids.acme}/sites/${ids.otherSite}`)).statusCode).toBe(404);
    expect((await call("kc-all", "GET", `/api/v1/customers/${ids.other}/sites/${ids.otherSite}`)).statusCode).toBe(404);
    expect((await call("kc-all", "GET", `/api/v1/customers/${ids.acme}/sites/not-a-uuid`)).statusCode).toBe(400);
  });

  it("lists DHCP leases and options with their subnet and site", async () => {
    const leases = (await call("kc-all", "GET", `/api/v1/customers/${ids.acme}/dhcp/leases?state=active&limit=50`)).json();
    expect(leases.total).toBeGreaterThan(50);
    expect(leases.items[0]).toMatchObject({ state: "active", subnet: expect.any(String), site: expect.any(String) });
    const options = (await call("kc-all", "GET", `/api/v1/customers/${ids.acme}/dhcp/options`)).json().items as { level: string; code: number; site: string | null }[];
    expect(options.some(o => o.level === "server" && o.code === 6)).toBe(true);
    expect(options.filter(o => o.level === "network").every(o => o.site)).toBe(true);
  });

  it("only administrators change location attribute names", async () => {
    const body = { attribute: "Campus", level: "building", priority: 50 };
    expect((await call("kc-all", "POST", "/api/v1/location-attributes", body)).statusCode).toBe(403);
    const made = await call("kc-admin", "POST", "/api/v1/location-attributes", body);
    expect(made.statusCode).toBe(201);
    expect((await call("kc-all", "GET", "/api/v1/location-attributes")).json().items.some((a: { attribute: string }) => a.attribute === "Campus")).toBe(true);
    expect((await call("kc-admin", "POST", "/api/v1/location-attributes", { ...body, attribute: "<script>" })).statusCode).toBe(400);
    expect((await call("kc-admin", "DELETE", `/api/v1/location-attributes/${made.json().id}`)).statusCode).toBe(204);
  });

  it("records a sign-in once per session and a sign-out", async () => {
    await call("kc-all", "GET", "/api/v1/me", undefined, "kc-session-0001");
    await call("kc-all", "GET", "/api/v1/me", undefined, "kc-session-0001");
    expect((await call("kc-all", "POST", "/api/v1/me/sign-out", undefined, "kc-session-0001")).statusCode).toBe(204);
    const audit = (await call("kc-admin", "GET", "/api/v1/audit?entity=session")).json().items as { action: string; entityId: string; actorName: string }[];
    expect(audit.map(a => `${a.action}:${a.entityId}:${a.actorName}`).sort()).toEqual(["sign_in:kc-session-0001:All", "sign_out:kc-session-0001:All"]);
  });
});

describe("findings lifecycle, imports, changes and servers API", () => {
  const findings = async (sub: string) => (await call(sub, "GET", `/api/v1/customers/${ids.acme}/findings`)).json().items as { id: string; code: string; status: string; canAct: boolean; firstSeenAt: string }[];

  it("operators acknowledge and accept risks with a reason and an expiry; viewers cannot", async () => {
    const list = await findings("kc-op");
    const f = list.find(x => x.code === "A_WITHOUT_PTR")!;
    expect(f).toMatchObject({ status: "open", canAct: true });
    expect((await findings("kc-all")).find(x => x.id === f.id)!.canAct).toBe(false);
    const url = `/api/v1/customers/${ids.acme}/findings/${f.id}/status`;
    expect((await call("kc-all", "POST", url, { status: "acknowledged" })).statusCode).toBe(403);
    expect((await call("kc-op", "POST", url, { status: "acknowledged", comment: "Ticket 123" })).json()).toMatchObject({ status: "acknowledged", comment: "Ticket 123" });
    expect((await call("kc-op", "POST", url, { status: "accepted_risk", comment: "Lab host" })).statusCode).toBe(400);
    const until = new Date(Date.now() + 30 * 86400000).toISOString();
    expect((await call("kc-op", "POST", url, { status: "accepted_risk", comment: "Lab host, no reverse zone", until })).json()).toMatchObject({ status: "accepted_risk", acceptedUntil: expect.any(String) });
    // The next import keeps the finding, its first-seen time and the accepted risk.
    await pg.query("SELECT synecc.refresh_findings($1)", [ids.acme]);
    expect((await findings("kc-op")).find(x => x.id === f.id)).toMatchObject({ status: "accepted_risk", firstSeenAt: f.firstSeenAt });
    const hist = (await call("kc-op", "GET", `/api/v1/customers/${ids.acme}/findings/history`)).json();
    expect(hist.suppressions[0]).toMatchObject({ code: "A_WITHOUT_PTR", reason: "Lab host, no reverse zone", createdBy: "Operator" });
    expect((await call("kc-op", "POST", url, { status: "open" })).json().status).toBe("open");
  });

  it("lists import runs with outcome counts; raw import errors are for administrators", async () => {
    const runs = (await call("kc-all", "GET", `/api/v1/customers/${ids.acme}/imports`)).json().items as { id: string; status: string; mode: string; counts: Record<string, { created: number }> }[];
    expect(runs[0]).toMatchObject({ status: "succeeded", mode: "full" });
    expect(runs.some(r => (r.counts.subnet?.created ?? 0) > 0)).toBe(true);
    expect((await call("kc-all", "GET", `/api/v1/customers/${ids.acme}/imports/${runs[0]!.id}/errors`)).statusCode).toBe(403);
    expect((await call("kc-admin", "GET", `/api/v1/customers/${ids.acme}/imports/${runs[0]!.id}/errors`)).statusCode).toBe(200);
  });

  it("logs changes between imports, filtered by module", async () => {
    const src = demoCompanySnapshots(DEMO_COMPANIES[4]!, { seed: 5, scale: 0.1 })[0]!;
    await pg.query("UPDATE synecc.ipam_subnet SET content_hash = 'stale' WHERE customer_id = $1 AND source = $2 AND kind = 'network'", [ids.acme, src.source]);
    await pg.transaction(tx => loadSnapshot(tx, { customerId: ids.acme!, source: src.source, result: src.result }));
    const changes = (await call("kc-all", "GET", `/api/v1/customers/${ids.acme}/changes`)).json().items as { change: string; objectType: string }[];
    expect(changes.some(c => c.change === "updated" && c.objectType === "subnet")).toBe(true);
    expect((await call("kc-ipam", "GET", `/api/v1/customers/${ids.acme}/changes`)).json().items.every((c: { objectType: string }) => c.objectType === "subnet" || c.objectType === "address")).toBe(true);
  });

  it("lists DHCP servers with failover, and utilisation history", async () => {
    const servers = (await call("kc-all", "GET", `/api/v1/customers/${ids.acme}/servers`)).json().items as { name: string; failoverPartner: string | null; ranges: number }[];
    expect(servers.filter(v => v.failoverPartner).length).toBe(4);
    expect(servers.find(v => v.name === "ib-dhcp-01.example.net")!.ranges).toBeGreaterThan(0);
    expect((await call("kc-ipam", "GET", `/api/v1/customers/${ids.acme}/servers`)).statusCode).toBe(403);
    const u = (await call("kc-all", "GET", `/api/v1/customers/${ids.acme}/utilisation`)).json().items;
    expect(u).toHaveLength(1);
  });

  it("customer utilisation thresholds are validated", async () => {
    const c = (await call("kc-admin", "GET", `/api/v1/customers/${ids.acme}`)).json();
    expect(c).toMatchObject({ utilWarn: 80, utilCrit: 95 });
    const body = { name: c.name, status: c.status, platforms: c.platforms, utilWarn: 90, utilCrit: 85 };
    expect((await call("kc-admin", "PUT", `/api/v1/customers/${ids.acme}`, body)).statusCode).toBe(400);
    expect((await call("kc-admin", "PUT", `/api/v1/customers/${ids.acme}`, { ...body, utilWarn: 70, utilCrit: 90 })).json()).toMatchObject({ utilWarn: 70, utilCrit: 90 });
  });
});
describe("CMDB API", () => {
  it("lists CMDB items with network, DNS names and findings, and joins them into subnet endpoints and addresses", async () => {
    const items = (await call("kc-all", "GET", `/api/v1/customers/${ids.acme}/cmdb`)).json().items as { name: string; subnet: string | null; codes: string[] | null; dns: string[] | null }[];
    expect(items.length).toBeGreaterThan(20);
    expect(items.some(c => c.subnet === null && (c.codes ?? []).includes("CMDB_OUTSIDE_SUBNETS"))).toBe(true);
    const server = items.find(c => c.subnet && c.dns)!;
    const subnet = (await pg.query<{ id: string }>("SELECT id FROM synecc.ipam_subnet WHERE customer_id = $1 AND network = $2::cidr LIMIT 1", [ids.acme, server.subnet])).rows[0]!.id;
    const ep = (await call("kc-all", "GET", `/api/v1/customers/${ids.acme}/subnets/${subnet}/endpoints`)).json().endpoints as { cmdb: { name: string }[] }[];
    expect(ep.some(e => e.cmdb.some(c => c.name === server.name))).toBe(true);
    const addr = (await call("kc-all", "GET", `/api/v1/customers/${ids.acme}/addresses?kind=fixed&limit=5000`)).json().items as { cmdb: string[] | null }[];
    expect(addr.some(a => (a.cmdb ?? []).length > 0)).toBe(true);
  });

  it("another customer's CMDB stays invisible", async () => {
    expect((await call("kc-all", "GET", `/api/v1/customers/${ids.other}/cmdb`)).statusCode).toBe(404);
  });
});
describe("profile and access review", () => {
  it("saves the default company and start screen; a company the person cannot see is refused", async () => {
    const r = await call("kc-all", "PATCH", "/api/v1/me/preferences", { defaultCustomerId: ids.acme, startScreen: "sites" });
    expect(r.json()).toMatchObject({ defaultCustomerId: ids.acme, startScreen: "sites" });
    expect((await call("kc-all", "PATCH", "/api/v1/me/preferences", { defaultCustomerId: ids.other })).statusCode).toBe(403);
    expect((await call("kc-all", "PATCH", "/api/v1/me/preferences", { startScreen: "../etc" })).statusCode).toBe(400);
    expect((await call("kc-all", "GET", "/api/v1/me")).json().person).toMatchObject({ defaultCustomerId: ids.acme, startScreen: "sites" });
  });

  it("lists grants with review flags for administrators and records a review", async () => {
    expect((await call("kc-all", "GET", "/api/v1/access-review")).statusCode).toBe(403);
    await pg.query("INSERT INTO synecc.person (idp_subject, email, display_name) VALUES ('pending:new@x.example', 'new@x.example', 'Newcomer')");
    await pg.query("INSERT INTO synecc.access_grant (customer_id, subject_person_id, role, modules, valid_to) SELECT $1, id, 'viewer', '{dns}', now() + interval '10 days' FROM synecc.person WHERE email = 'new@x.example'", [ids.acme]);
    const body = (await call("kc-admin", "GET", "/api/v1/access-review")).json();
    expect(body.grants.find((g: { email: string }) => g.email === "new@x.example")).toMatchObject({ neverSignedIn: true, endingSoon: true, expired: false });
    const made = await call("kc-admin", "POST", "/api/v1/access-reviews", { customerId: ids.acme, notes: "Quarterly review", revoked: 0 });
    expect(made.statusCode).toBe(201);
    expect((await call("kc-admin", "GET", "/api/v1/access-review")).json().reviews[0]).toMatchObject({ customerId: ids.acme, reviewedBy: "Admin", notes: "Quarterly review" });
    expect((await call("kc-all", "POST", "/api/v1/access-reviews", { customerId: ids.acme })).statusCode).toBe(403);
  });
});
describe("administration: health, settings, hardening", () => {
  it("system health is for administrators", async () => {
    expect((await call("kc-all", "GET", "/api/v1/admin/health")).statusCode).toBe(403);
    const h = (await call("kc-admin", "GET", "/api/v1/admin/health")).json();
    expect(h).toMatchObject({ migrations: { count: expect.any(Number) }, imports: { last24h: expect.any(Number) }, api: { uptimeSeconds: expect.any(Number) } });
  });

  it("settings: everyone reads, administrators change within range, warning stays below critical", async () => {
    const items = (await call("kc-all", "GET", "/api/v1/settings")).json().items as { key: string; value: number }[];
    expect(items.find(s => s.key === "retention.import_error_days")?.value).toBe(90);
    expect((await call("kc-all", "PUT", "/api/v1/settings/retention.import_error_days", { value: 30 })).statusCode).toBe(403);
    expect((await call("kc-admin", "PUT", "/api/v1/settings/retention.import_error_days", { value: 2 })).statusCode).toBe(400);
    expect((await call("kc-admin", "PUT", "/api/v1/settings/state.worker_heartbeat", { value: 2 })).statusCode).toBe(404);
    expect((await call("kc-admin", "PUT", "/api/v1/settings/defaults.util_warn", { value: 96 })).statusCode).toBe(400);
    expect((await call("kc-admin", "PUT", "/api/v1/settings/defaults.util_warn", { value: 70 })).json()).toMatchObject({ value: 70 });
    const made = (await pg.query<{ w: number }>("INSERT INTO synecc.customer (name) VALUES ('Defaults Co') RETURNING util_warn AS w")).rows[0]!.w;
    expect(made).toBe(70);
  });

  it("answers carry security headers and are not cached", async () => {
    const r = await call("kc-all", "GET", "/api/v1/settings");
    expect(r.headers).toMatchObject({ "x-content-type-options": "nosniff", "x-frame-options": "DENY", "cache-control": "no-store", "referrer-policy": "no-referrer" });
    expect(String(r.headers["content-security-policy"])).toContain("default-src 'none'");
  });

  it("heavy routes have their own, lower rate limit", async () => {
    const body = { title: "t", format: "xlsx", columns: [{ key: "a", label: "A" }], rows: [{ a: 1 }] };
    let limited = 0;
    for (let i = 0; i < 22; i++) if ((await call("kc-all", "POST", "/api/v1/export", body)).statusCode === 429) limited++;
    expect(limited).toBeGreaterThan(0);
  });
});
describe("global search", () => {
  it("classifies IP addresses, prefixes, MAC addresses and text", async () => {
    const { classify } = await import("./search.js");
    expect(classify("10.1.2.3")).toEqual({ kind: "ip", value: "10.1.2.3" });
    expect(classify("2001:db8::1")).toEqual({ kind: "ip", value: "2001:db8::1" });
    expect(classify("10.1.0.0/16")).toEqual({ kind: "cidr", value: "10.1.0.0/16" });
    expect(classify("AA-BB-CC-DD-EE-FF")).toEqual({ kind: "mac", value: "aa:bb:cc:dd:ee:ff" });
    expect(classify("aabb.ccdd.eeff")).toEqual({ kind: "mac", value: "aa:bb:cc:dd:ee:ff" });
    expect(classify("Lab 1")).toEqual({ kind: "text", value: "lab 1" });
    expect(classify("10.1.2.300").kind).toBe("text");
  });

  it("finds an address across subnet, DNS, IPAM and CMDB, only where granted", async () => {
    const ip = (await pg.query<{ ip: string }>("SELECT host(c.ip) AS ip FROM synecc.cmdb_item c WHERE c.customer_id = $1 AND c.subnet_id IS NOT NULL LIMIT 1", [ids.acme])).rows[0]!.ip;
    const all = (await call("kc-all", "GET", `/api/v1/search?q=${ip}`)).json();
    expect(all.kind).toBe("ip");
    const types = new Set((all.items as { type: string; customer: string }[]).map(h => h.type));
    for (const t of ["Subnet", "IP address", "DNS record", "CMDB item"]) expect(types, t).toContain(t);
    expect((all.items as { customer: string }[]).every(h => h.customer === "Tailspin")).toBe(true);
    const ipamOnly = (await call("kc-ipam", "GET", `/api/v1/search?q=${ip}`)).json().items as { type: string }[];
    expect(ipamOnly.some(h => h.type === "DNS record")).toBe(false);
    expect(ipamOnly.some(h => h.type === "Subnet")).toBe(true);
  });

  it("text and prefix searches; nothing from another company; tiny queries are refused", async () => {
    const lab = (await call("kc-all", "GET", "/api/v1/search?q=Lab 1")).json().items as { type: string; label: string }[];
    expect(lab.some(h => h.type === "Subnet")).toBe(true);
    const cidr = (await call("kc-all", "GET", "/api/v1/search?q=10.0.0.0/8")).json().items as { customer: string }[];
    expect(cidr.length).toBeGreaterThan(0);
    expect(cidr.every(h => h.customer === "Tailspin")).toBe(true);
    expect((await call("kc-all", "GET", "/api/v1/search?q=a")).statusCode).toBe(400);
  });
});
describe("VLAN and IPv6 views", () => {
  it("lists VLANs per site with their subnets and interfaces, and IPv6 prefixes with their IPv4 pair", async () => {
    const vl = (await call("kc-all", "GET", `/api/v1/customers/${ids.acme}/vlans`)).json().items as { id: string; vlanId: string; site: string; v4: number; interfaces: number }[];
    expect(vl.length).toBeGreaterThan(10);
    const one = vl.find(v => v.v4 > 0 && v.interfaces > 0)!;
    const d = (await call("kc-all", "GET", `/api/v1/customers/${ids.acme}/vlans/${one.id}`)).json();
    expect(d.subnets.length).toBeGreaterThan(0);
    expect(d.interfaces.length).toBeGreaterThan(0);
    const v6 = (await call("kc-all", "GET", `/api/v1/customers/${ids.acme}/ipv6`)).json().items as { network: string; ipv4Pair: string | null }[];
    expect(v6.every(p => p.network.includes(":"))).toBe(true);
    expect((await call("kc-all", "GET", `/api/v1/customers/${ids.acme}/vlans/${ids.otherSite}`)).statusCode).toBe(404);
  });
});
describe("insights and forecast", () => {
  it("compares the companies a person can see, with numbers only for granted modules", async () => {
    const all = (await call("kc-all", "GET", "/api/v1/insights")).json().items as { name: string; subnets: number; leases: number; ipam: boolean }[];
    expect(all.map(c => c.name)).toEqual(["Tailspin"]);
    expect(all[0]).toMatchObject({ ipam: true });
    expect(all[0]!.subnets).toBeGreaterThan(0);
    const ipam = (await call("kc-ipam", "GET", "/api/v1/insights")).json().items as { leases: number }[];
    expect(ipam[0]!.leases).toBe(0);
  });

  it("forecasts days until full from the utilisation history", async () => {
    const { backfillUtilisation } = await import("@synecc/worker");
    await backfillUtilisation({ query: (sql: string, p?: unknown[]) => pg.query(sql, p) as never }, [ids.acme!]);
    const f = (await call("kc-all", "GET", `/api/v1/customers/${ids.acme}/forecast`)).json();
    expect(f.customer).toMatchObject({ points: expect.any(Number) });
    expect(f.customer.growthPerDay).toBeGreaterThan(0);
    expect(f.customer.daysToFull).toBeGreaterThan(0);
    expect(f.subnets.length).toBeGreaterThan(0);
    expect(f.subnets[0].daysToFull ?? 0).toBeLessThanOrEqual(f.subnets.at(-1).daysToFull ?? 1e9);
    expect((await call("kc-all", "GET", `/api/v1/customers/${ids.other}/forecast`)).statusCode).toBe(404);
  });
});