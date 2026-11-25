/**
 * Governance API tests on PGlite with the real migrations and real JWT checks.
 * Covers the customer isolation rule for every endpoint (AGENTS.md section 3.3): a person never reads
 * or changes a customer, team, person or grant they are not entitled to.
 */
import { PGlite } from "@electric-sql/pglite";
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from "jose";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { migrate } from "@synecc/db";
import { buildApp } from "./app.js";
import { oidcVerifier } from "./auth.js";
import { enterPersonScope, type Database, type Queryable } from "./db.js";

const ISSUER = "http://keycloak.test/realms/synecc";
const pg = new PGlite();
let app: FastifyInstance;
let token: (sub: string, email: string, verified?: boolean) => Promise<string>;

function pgliteDatabase(db: PGlite): Database {
  return {
    withPerson: (identity, fn) => db.transaction(async tx => {
      const q: Queryable = { query: async (sql, params) => { const r = await tx.query<never>(sql, params); return { rows: r.rows, rowCount: r.affectedRows ?? r.rows.length }; } };
      return fn(q, await enterPersonScope(q, identity));
    }),
    close: () => db.close()
  };
}

beforeAll(async () => {
  await migrate(pg);
  // Bootstrap: one administrator, as `pnpm run db:make-admin` would do.
  await pg.query("INSERT INTO synecc.person (idp_subject, email, display_name, is_platform_admin) VALUES ('kc-admin', 'admin@systal.example', 'Admin', true)");
  const { publicKey, privateKey } = await generateKeyPair("RS256");
  const jwk = { ...(await exportJWK(publicKey)), kid: "k", alg: "RS256" };
  token = (sub, email, verified = true) => new SignJWT({ email, email_verified: verified, name: sub })
    .setProtectedHeader({ alg: "RS256", kid: "k" }).setIssuer(ISSUER).setAudience("synecc-api").setSubject(sub).setIssuedAt().setExpirationTime("5m").sign(privateKey);
  app = await buildApp({ verifyToken: oidcVerifier({ issuer: ISSUER, audience: "synecc-api", keys: createLocalJWKSet({ keys: [jwk] }) }), db: pgliteDatabase(pg), rateLimitPerMinute: 10000 });
});

afterAll(async () => { await app.close(); await pg.close(); });

const call = async (who: [string, string], method: "GET" | "POST" | "PUT" | "DELETE" | "PATCH", url: string, payload?: object) =>
  app.inject({ method, url, payload, headers: { authorization: `Bearer ${await token(who[0], who[1])}` } });

const ADMIN: [string, string] = ["kc-admin", "admin@systal.example"];
const ANALYST: [string, string] = ["kc-analyst", "analyst@systal.example"];
const CUSTOMER_USER: [string, string] = ["kc-globex", "it@globex.example"];
const ids: Record<string, string> = {};

describe("governance API", () => {
  it("creates a person on first sign-in, without any rights", async () => {
    const res = await call(ANALYST, "GET", "/api/v1/me");
    expect(res.statusCode).toBe(200);
    expect(res.json().person).toMatchObject({ email: "analyst@systal.example", isPlatformAdmin: false, timeZone: "Etc/GMT", kind: "systal" });
    expect(res.json().grants).toEqual([]);
  });

  it("an administrator creates customers, a team, members and a grant", async () => {
    const acme = await call(ADMIN, "POST", "/api/v1/customers", { code: "acme", name: "Acme", status: "active", platforms: "Infoblox NIOS" });
    expect(acme.statusCode).toBe(201);
    expect(acme.json().code).toBe("ACME");
    ids.acme = acme.json().id;
    ids.globex = (await call(ADMIN, "POST", "/api/v1/customers", { name: "Globex" })).json().id;
    ids.noc = (await call(ADMIN, "POST", "/api/v1/teams", { name: "NOC" })).json().id;
    const people = (await call(ADMIN, "GET", "/api/v1/people")).json().items as { id: string; email: string }[];
    ids.analyst = people.find(p => p.email === "analyst@systal.example")!.id;
    const members = await call(ADMIN, "PUT", `/api/v1/teams/${ids.noc}/members`, { personIds: [ids.analyst] });
    expect(members.json().items).toHaveLength(1);
    const grant = await call(ADMIN, "POST", "/api/v1/grants", { customerId: ids.acme, subjectTeamId: ids.noc, role: "viewer", modules: ["ipam", "dns"] });
    expect(grant.statusCode).toBe(201);
    expect(grant.json()).toMatchObject({ customerName: "Acme", subjectName: "NOC", subjectKind: "team", active: true });
  });

  it("the analyst then sees Acme only, and only their own grants", async () => {
    expect((await call(ANALYST, "GET", "/api/v1/customers")).json().items.map((c: { name: string }) => c.name)).toEqual(["Acme"]);
    expect((await call(ANALYST, "GET", `/api/v1/customers/${ids.globex}`)).statusCode).toBe(404);
    expect((await call(ANALYST, "GET", "/api/v1/grants")).json().items).toHaveLength(1);
    expect((await call(ANALYST, "GET", "/api/v1/me")).json().grants[0].modules).toEqual(["ipam", "dns"]);
  });

  it("a non-administrator gets 403 on every change", async () => {
    const attempts = await Promise.all([
      call(ANALYST, "POST", "/api/v1/customers", { name: "Rogue" }),
      call(ANALYST, "PUT", `/api/v1/customers/${ids.acme}`, { name: "Acme 2" }),
      call(ANALYST, "DELETE", `/api/v1/customers/${ids.acme}`),
      call(ANALYST, "POST", "/api/v1/grants", { customerId: ids.globex, subjectPersonId: ids.analyst, role: "viewer", modules: ["ipam"] }),
      call(ANALYST, "PUT", `/api/v1/teams/${ids.noc}/members`, { personIds: [] }),
      call(ANALYST, "GET", "/api/v1/audit")
    ]);
    expect(attempts.map(r => r.statusCode)).toEqual([403, 403, 403, 403, 403, 403]);
  });

  it("customer staff pre-registered by an administrator are linked at first sign-in and see only their customer", async () => {
    const p = await call(ADMIN, "POST", "/api/v1/people", { email: "IT@globex.example", displayName: "Globex IT", homeCustomerId: ids.globex });
    expect(p.json()).toMatchObject({ kind: "customer", signedInOnce: false });
    await call(ADMIN, "POST", "/api/v1/grants", { customerId: ids.globex, subjectPersonId: p.json().id, role: "customer_admin", modules: ["ipam"] });
    const me = (await call(CUSTOMER_USER, "GET", "/api/v1/me")).json();
    expect(me.person).toMatchObject({ id: p.json().id, displayName: "Globex IT" });
    expect((await call(CUSTOMER_USER, "GET", "/api/v1/customers")).json().items.map((c: { name: string }) => c.name)).toEqual(["Globex"]);
    expect((await call(CUSTOMER_USER, "GET", "/api/v1/people")).json().items).toHaveLength(1);
  });

  it("everyone can set their own preferences, with validation", async () => {
    const ok = await call(ANALYST, "PATCH", "/api/v1/me/preferences", { timeZone: "America/Sao_Paulo", palette: "systal-light" });
    expect(ok.json()).toMatchObject({ timeZone: "America/Sao_Paulo", palette: "systal-light" });
    expect((await call(ANALYST, "PATCH", "/api/v1/me/preferences", { timeZone: "Mars/Olympus" })).statusCode).toBe(400);
  });

  it("validates input and maps database conflicts", async () => {
    expect((await call(ADMIN, "POST", "/api/v1/customers", { name: "" })).json().error.code).toBe("VALIDATION_ERROR");
    expect((await call(ADMIN, "POST", "/api/v1/customers", { name: "Acme" })).json().error.code).toBe("CONFLICT");
    expect((await call(ADMIN, "POST", "/api/v1/grants", { customerId: ids.acme, subjectTeamId: ids.noc, subjectPersonId: ids.analyst, role: "viewer", modules: ["dns"] })).statusCode).toBe(400);
    expect((await call(ADMIN, "GET", "/api/v1/customers/not-a-uuid")).json().error.code).toBe("VALIDATION_ERROR");
  });

  it("an administrator cannot lock themselves out", async () => {
    const me = (await call(ADMIN, "GET", "/api/v1/me")).json().person;
    const res = await call(ADMIN, "PUT", `/api/v1/people/${me.id}`, { email: me.email, displayName: me.displayName, isPlatformAdmin: false });
    expect(res.json().error.code).toBe("SELF_LOCKOUT");
    expect((await call(ADMIN, "DELETE", `/api/v1/people/${me.id}`)).json().error.code).toBe("SELF_LOCKOUT");
  });

  it("records every change in the audit trail with the actor", async () => {
    await call(ADMIN, "PUT", `/api/v1/teams/${ids.noc}`, { name: "NOC", description: "24x7 operations" });
    const items = (await call(ADMIN, "GET", "/api/v1/audit?entity=team")).json().items as { action: string; actorName: string; after: { description: string } }[];
    expect(items[0]).toMatchObject({ action: "update", actorName: "Admin", after: { description: "24x7 operations" } });
  });

  it("deleting a customer removes its grants (with audit), and the analyst loses it", async () => {
    expect((await call(ADMIN, "DELETE", `/api/v1/customers/${ids.acme}`)).statusCode).toBe(204);
    expect((await call(ANALYST, "GET", "/api/v1/customers")).json().items).toEqual([]);
    expect((await call(ADMIN, "DELETE", `/api/v1/customers/${ids.acme}`)).statusCode).toBe(404);
  });
});
