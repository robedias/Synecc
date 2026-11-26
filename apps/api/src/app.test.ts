import { exportJWK, generateKeyPair, SignJWT, createLocalJWKSet } from "jose";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp } from "./app.js";
import { oidcVerifier } from "./auth.js";

const ISSUER = "http://keycloak.test/realms/synecc";
const AUDIENCE = "synecc-api";
let app: FastifyInstance;
let sign: (claims: Record<string, unknown>, opts?: { issuer?: string; exp?: string }) => Promise<string>;

beforeAll(async () => {
  const { publicKey, privateKey } = await generateKeyPair("RS256");
  const jwk = { ...(await exportJWK(publicKey)), kid: "test", alg: "RS256" };
  sign = (claims, o = {}) => new SignJWT(claims).setProtectedHeader({ alg: "RS256", kid: "test" })
    .setIssuer(o.issuer ?? ISSUER).setAudience(AUDIENCE).setSubject("kc-123").setIssuedAt().setExpirationTime(o.exp ?? "5m").sign(privateKey);
  app = await buildApp({ verifyToken: oidcVerifier({ issuer: ISSUER, audience: AUDIENCE, keys: createLocalJWKSet({ keys: [jwk] }) }), rateLimitPerMinute: 1000 });
});

afterAll(async () => { await app.close(); });

describe("authentication", () => {
  it("health is public", async () => {
    const res = await app.inject({ method: "GET", url: "/health" });
    expect(res.statusCode).toBe(200);
  });
  it("rejects API calls without a token", async () => {
    const res = await app.inject({ method: "GET", url: "/api/v1/me" });
    expect(res.statusCode).toBe(401);
    expect(res.json().error.code).toBe("UNAUTHENTICATED");
  });
  it("rejects a token from another issuer", async () => {
    const token = await sign({ email: "x@y.z" }, { issuer: "http://evil.test" });
    const res = await app.inject({ method: "GET", url: "/api/v1/me", headers: { authorization: `Bearer ${token}` } });
    expect(res.statusCode).toBe(401);
  });
  it("accepts a valid token and returns the identity", async () => {
    const token = await sign({ email: "Engineer@Systal.example", name: "NOC Engineer" });
    const res = await app.inject({ method: "GET", url: "/api/v1/me", headers: { authorization: `Bearer ${token}` } });
    expect(res.statusCode).toBe(200);
    expect(res.json().identity).toEqual({ subject: "kc-123", email: "engineer@systal.example", emailVerified: false, name: "NOC Engineer", sessionId: null });
  });
});

describe("planner endpoint", () => {
  const call = async (body: unknown) => {
    const token = await sign({});
    return app.inject({ method: "POST", url: "/api/v1/planner/plan", headers: { authorization: `Bearer ${token}` }, payload: body as object });
  };
  it("plans subnets and returns calculator details", async () => {
    const res = await call({ container: "10.40.0.0/22", used: ["10.40.0.0/24"], requests: [{ name: "Users", hosts: 200 }, { name: "Management", hosts: 30 }] });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.allocations.map((a: { cidr: string }) => a.cidr)).toEqual(["10.40.1.0/24", "10.40.2.0/27"]);
    expect(body.allocations[0].details.usableHosts).toBe(254);
  });
  it("rejects invalid input with a clear code", async () => {
    expect((await call({ container: "10.40.0.1/22", requests: [{ name: "A", hosts: 10 }] })).json().error.code).toBe("INVALID_PREFIX");
    expect((await call({ container: "10.40.0.0/22", requests: [{ name: "A" }] })).json().error.code).toBe("VALIDATION_ERROR");
  });
});
