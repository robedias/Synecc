/** Inventory API on PGlite: subnets, zones, imports and correlated endpoints, with customer and module isolation. */
import { readdirSync, readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from "jose";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { migrate } from "@synecc/db";
import { importMicrosoftIpam } from "@synecc/connectors";
import { loadSnapshot } from "@synecc/worker";
import { buildApp } from "./app.js";
import { oidcVerifier } from "./auth.js";
import { enterPersonScope, type Database, type Queryable } from "./db.js";

const ISSUER = "http://keycloak.test/realms/synecc";
const pg = new PGlite();
const ids: Record<string, string> = {};
let app: FastifyInstance;
let sign: (sub: string) => Promise<string>;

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
  ids.acme = await one("INSERT INTO synecc.customer (name) VALUES ('Acme') RETURNING id");
  ids.globex = await one("INSERT INTO synecc.customer (name) VALUES ('Globex') RETURNING id");
  const both = await one("INSERT INTO synecc.person (idp_subject, email, display_name) VALUES ('kc-both', 'both@x.example', 'Both') RETURNING id");
  const ipam = await one("INSERT INTO synecc.person (idp_subject, email, display_name) VALUES ('kc-ipam', 'ipam@x.example', 'IPAM only') RETURNING id");
  await pg.query("INSERT INTO synecc.access_grant (customer_id, subject_person_id, role, modules) VALUES ($1, $2, 'viewer', '{ipam,dns}'), ($1, $3, 'viewer', '{ipam}'), ($4, $3, 'viewer', '{dns}')", [ids.acme, both, ipam, ids.globex]);
  const dir = new URL("../../../packages/connectors/fixtures/microsoft/", import.meta.url);
  const result = importMicrosoftIpam(readdirSync(dir).map(name => ({ name, text: readFileSync(new URL(name, dir), "utf8") })));
  await pg.transaction(tx => loadSnapshot(tx, { customerId: ids.acme!, source: "microsoft-ipam:acme", result }));
  ids.subnet = (await pg.query<{ id: string }>("SELECT id FROM synecc.ipam_subnet WHERE network = '10.20.24.0/23'")).rows[0]!.id;

  const { publicKey, privateKey } = await generateKeyPair("RS256");
  const jwk = { ...(await exportJWK(publicKey)), kid: "k", alg: "RS256" };
  sign = sub => new SignJWT({ email: `${sub}@x.example`, email_verified: true }).setProtectedHeader({ alg: "RS256", kid: "k" })
    .setIssuer(ISSUER).setAudience("synecc-api").setSubject(sub).setIssuedAt().setExpirationTime("5m").sign(privateKey);
  app = await buildApp({ verifyToken: oidcVerifier({ issuer: ISSUER, audience: "synecc-api", keys: createLocalJWKSet({ keys: [jwk] }) }), db: database, rateLimitPerMinute: 10000 });
});

afterAll(async () => { await app.close(); await pg.close(); });

const get = async (sub: string, url: string) => app.inject({ method: "GET", url, headers: { authorization: `Bearer ${await sign(sub)}` } });

describe("inventory API", () => {
  it("lists a customer's subnets and zones for granted modules", async () => {
    const subnets = (await get("kc-both", `/api/v1/customers/${ids.acme}/subnets`)).json().items as { network: string; vlan: string | null }[];
    expect(subnets.map(s => s.network)).toEqual(["10.20.0.0/16", "10.20.24.0/23", "192.0.2.0/29"]);
    expect(subnets[1]?.vlan).toBe("1520");
    const zones = (await get("kc-both", `/api/v1/customers/${ids.acme}/zones`)).json().items as { fqdn: string; records: number }[];
    expect(zones.map(z => `${z.fqdn}:${z.records}`)).toEqual(["20.10.in-addr.arpa:1", "corp.example.net:2"]);
    expect((await get("kc-both", `/api/v1/customers/${ids.acme}/imports`)).json().items[0]).toMatchObject({ status: "partial", platform: "microsoft-ipam", message: expect.stringMatching(/nothing was removed/) });
  });

  it("correlates the endpoints of one subnet across IPAM, DHCP and DNS", async () => {
    const body = (await get("kc-both", `/api/v1/customers/${ids.acme}/subnets/${ids.subnet}/endpoints`)).json();
    const byIp = Object.fromEntries((body.endpoints as { ip: string }[]).map(e => [e.ip, e]));
    expect(Object.keys(byIp)).toEqual(["10.20.24.10", "10.20.24.95"]);
    expect(byIp["10.20.24.10"]).toMatchObject({ names: ["srv-ex01", "srv-ex01.corp.example.net"], macs: ["00:11:22:33:44:55"], findings: [] });
    expect(byIp["10.20.24.95"]).toMatchObject({ names: ["reception"], findings: [] });
  });

  it("without a DNS grant, endpoints come without DNS-based findings", async () => {
    const body = (await get("kc-ipam", `/api/v1/customers/${ids.acme}/subnets/${ids.subnet}/endpoints`)).json();
    expect(body.access).toEqual({ ipam: true, dns: false, dhcp: false });
    expect(body.endpoints.find((e: { ip: string }) => e.ip === "10.20.24.10").names).toEqual(["srv-ex01"]); // IPAM host name only
  });

  it("capacity: per-company counts respect grants; table inventory only for administrators", async () => {
    const both = (await get("kc-both", "/api/v1/admin/capacity")).json();
    expect(both.admin).toBe(false);
    expect(both.tables).toEqual([]);
    expect(both.companies.map((c: { name: string }) => c.name)).toEqual(["Acme"]);
    expect(both.companies[0].metrics).toMatchObject({ subnets_v4: 2, containers: 1, addresses: 2, dns_records: 3, zones: 2, sources: 1 });
    const ipamOnly = (await get("kc-ipam", "/api/v1/admin/capacity")).json();
    expect(ipamOnly.companies.find((c: { name: string }) => c.name === "Acme").metrics.dns_records).toBeUndefined();
    expect(ipamOnly.companies.find((c: { name: string }) => c.name === "Globex").metrics.subnets_v4).toBeUndefined();
  });

  it("lists addresses across platforms with DNS names and search", async () => {
    const all = (await get("kc-both", `/api/v1/customers/${ids.acme}/addresses`)).json();
    expect(all.total).toBe(2);
    const srv = all.items.find((x: { ip: string }) => x.ip === "10.20.24.10");
    expect(srv).toMatchObject({ kinds: ["ipam"], macs: ["00:11:22:33:44:55"], names: ["srv-ex01.corp.example.net"], ptr: ["srv-ex01.corp.example.net"], subnet: "10.20.24.0/23" });
    expect((await get("kc-both", `/api/v1/customers/${ids.acme}/addresses?q=10.20.24.9`)).json().items.map((x: { ip: string }) => x.ip)).toEqual(["10.20.24.95"]);
    expect((await get("kc-both", `/api/v1/customers/${ids.acme}/addresses?kind=reservation`)).json().total).toBe(1);
    const ipamOnly = (await get("kc-ipam", `/api/v1/customers/${ids.acme}/addresses`)).json();
    expect(ipamOnly.items.find((x: { ip: string }) => x.ip === "10.20.24.10").names).toBeNull();
  });

  it("enforces module and customer isolation", async () => {
    expect((await get("kc-ipam", `/api/v1/customers/${ids.acme}/zones`)).json().error.code).toBe("MODULE_NOT_GRANTED");
    expect((await get("kc-ipam", `/api/v1/customers/${ids.globex}/subnets`)).statusCode).toBe(403);
    expect((await get("kc-both", `/api/v1/customers/${ids.globex}/subnets`)).statusCode).toBe(404);
    expect((await get("kc-both", `/api/v1/customers/${ids.globex}/subnets/${ids.subnet}/endpoints`)).statusCode).toBe(404);
    expect((await get("kc-nobody", `/api/v1/customers/${ids.acme}/subnets`)).statusCode).toBe(404);
  });
});
