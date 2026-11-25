/** Connector registry API: admin-only changes, write-only secrets, status for granted people, test and run-now. */
import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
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
let sign: (sub: string) => Promise<string>;
let cust = "";
const drop = mkdtempSync(join(tmpdir(), "synecc-drop-"));

const database: Database = {
  withPerson: (identity, fn) => pg.transaction(async tx => {
    const q: Queryable = { query: async (sql, params) => { const r = await tx.query<never>(sql, params); return { rows: r.rows, rowCount: r.affectedRows ?? r.rows.length }; } };
    return fn(q, await enterPersonScope(q, identity));
  }),
  close: () => pg.close()
};

beforeAll(async () => {
  await migrate(pg);
  cust = (await pg.query<{ id: string }>("INSERT INTO synecc.customer (name) VALUES ('Acme') RETURNING id")).rows[0]!.id;
  await pg.query("INSERT INTO synecc.person (idp_subject, email, display_name, is_platform_admin) VALUES ('kc-admin', 'admin@x.example', 'Admin', true)");
  const viewer = (await pg.query<{ id: string }>("INSERT INTO synecc.person (idp_subject, email, display_name) VALUES ('kc-viewer', 'viewer@x.example', 'Viewer') RETURNING id")).rows[0]!.id;
  await pg.query("INSERT INTO synecc.access_grant (customer_id, subject_person_id, role, modules) VALUES ($1, $2, 'viewer', '{ipam}')", [cust, viewer]);
  cpSync(fileURLToPath(new URL("../../../packages/connectors/fixtures/microsoft/", import.meta.url)), join(drop, "IPAM_Export_20260101_120000"), { recursive: true });
  const { publicKey, privateKey } = await generateKeyPair("RS256");
  const jwk = { ...(await exportJWK(publicKey)), kid: "k", alg: "RS256" };
  sign = sub => new SignJWT({ email: `${sub}@x.example`, email_verified: true }).setProtectedHeader({ alg: "RS256", kid: "k" })
    .setIssuer(ISSUER).setAudience("synecc-api").setSubject(sub).setIssuedAt().setExpirationTime("5m").sign(privateKey);
  app = await buildApp({ verifyToken: oidcVerifier({ issuer: ISSUER, audience: "synecc-api", keys: createLocalJWKSet({ keys: [jwk] }) }), db: database, secretKey: randomBytes(32), rateLimitPerMinute: 10000 });
});

afterAll(async () => { await app.close(); await pg.close(); rmSync(drop, { recursive: true, force: true }); });

const call = async (sub: string, method: "GET" | "POST" | "PUT" | "DELETE", url: string, payload?: object) =>
  app.inject({ method, url, payload, headers: { authorization: `Bearer ${await sign(sub)}` } });

describe("connector registry API", () => {
  let id = "";

  it("an administrator adds a connector; the secret is never returned", async () => {
    const r = await call("kc-admin", "POST", "/api/v1/connectors", { customerId: cust, name: "Grid London", kind: "infoblox-wapi", baseUrl: "https://127.0.0.1:1", username: "synecc-ro", secret: "s3cret!", intervalMinutes: 60 }); // closed local port: no traffic leaves the machine
    expect(r.statusCode).toBe(201);
    id = r.json().id;
    expect(JSON.stringify(r.json())).not.toContain("s3cret");
    expect(r.json()).toMatchObject({ lastStatus: "never", kind: "infoblox-wapi" });
    const stored = (await pg.query<{ s: string }>("SELECT secret_ciphertext AS s FROM synecc.connector WHERE id = $1", [id])).rows[0]?.s;
    expect(stored).toMatch(/^v1:/);
    expect(stored).not.toContain("s3cret");
  });

  it("rejects plain http URLs and unknown kinds", async () => {
    expect((await call("kc-admin", "POST", "/api/v1/connectors", { customerId: cust, name: "x", kind: "infoblox-wapi", baseUrl: "http://gm.example.net" })).statusCode).toBe(400);
    expect((await call("kc-admin", "POST", "/api/v1/connectors", { customerId: cust, name: "x", kind: "solarwinds" })).statusCode).toBe(400);
  });

  it("granted people see status but cannot change, test or run connectors", async () => {
    expect((await call("kc-viewer", "GET", "/api/v1/connectors")).json().items.map((c: { name: string }) => c.name)).toEqual(["Grid London"]);
    const attempts = await Promise.all([
      call("kc-viewer", "POST", "/api/v1/connectors", { customerId: cust, name: "Rogue", kind: "infoblox-uddi" }),
      call("kc-viewer", "POST", `/api/v1/connectors/${id}/test`),
      call("kc-viewer", "POST", `/api/v1/connectors/${id}/run`),
      call("kc-viewer", "DELETE", `/api/v1/connectors/${id}`)
    ]);
    expect(attempts.map(a => a.statusCode)).toEqual([403, 403, 403, 403]);
  });

  it("tests a Microsoft collector drop folder and schedules a run", async () => {
    const m = await call("kc-admin", "POST", "/api/v1/connectors", { customerId: cust, name: "Microsoft DDI", kind: "microsoft-collector", options: { dropFolder: drop } });
    const t = (await call("kc-admin", "POST", `/api/v1/connectors/${m.json().id}/test`)).json();
    expect(t).toEqual({ ok: true, message: "Found IPAM_Export_20260101_120000 with 9 files" });
    expect((await call("kc-admin", "POST", `/api/v1/connectors/${m.json().id}/run`)).json().scheduled).toBe(true);
  });

  it("a failed test explains why instead of throwing", async () => {
    const t = (await call("kc-admin", "POST", `/api/v1/connectors/${id}/test`)).json();
    expect(t.ok).toBe(false);
    expect(t.message).not.toContain("s3cret");
  });
});
