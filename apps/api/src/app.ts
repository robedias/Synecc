import Fastify, { type FastifyInstance, type FastifyRequest } from "fastify";
import rateLimit from "@fastify/rate-limit";
import { z } from "zod";
import { parsePrefix, planSubnets, PrefixError, formatPrefix, ipv4Details } from "@synecc/ddi-model";
import { PALETTES, DEFAULT_PALETTE_ID } from "@synecc/ui";
import type { Identity, TokenVerifier } from "./auth.js";
import type { Database } from "./db.js";
import { ApiError, registerGovernance } from "./governance.js";
import { registerInventory } from "./inventory.js";
import { registerConnectors } from "./connectors.js";
import { registerAlerts } from "./alerts.js";
import { registerReports } from "./reports/routes.js";
import { registerSites } from "./sites.js";
import { registerAdmin } from "./admin.js";
import { registerSearch } from "./search.js";
import { registerInsights } from "./insights.js";

declare module "fastify" {
  interface FastifyRequest {
    identity: Identity | null;
  }
}

export interface AppOptions {
  verifyToken: TokenVerifier;
  logger?: boolean;
  /** Database for governance and customer data; without it only stateless routes are served. */
  db?: Database;
  /** AES-256-GCM key for connector credentials (SYNECC_SECRET_KEY); without it secrets cannot be stored or tested. */
  secretKey?: Buffer;
  /** Requests per minute per client on /api routes. */
  rateLimitPerMinute?: number;
}

const prefixString = z.string().min(3).max(64);
const planBody = z.object({
  container: prefixString,
  used: z.array(prefixString).max(10000).default([]),
  requests: z.array(z.object({
    name: z.string().min(1).max(100),
    hosts: z.number().int().positive().max(16_777_216).optional(),
    length: z.number().int().min(0).max(128).optional()
  }).refine(r => r.hosts !== undefined || r.length !== undefined, { message: "Give hosts or length" })).min(1).max(500),
  nibbleAlign: z.boolean().optional()
});

/** Standard error body: code and message, never a stack trace. */
const fail = (code: string, message: string, details?: unknown) => ({ error: { code, message, ...(details ? { details } : {}) } });

export async function buildApp(opts: AppOptions): Promise<FastifyInstance> {
  const app = Fastify({ logger: opts.logger ?? false, bodyLimit: 1_048_576 });
  app.decorateRequest("identity", null);

  await app.register(rateLimit, { max: opts.rateLimitPerMinute ?? 300, timeWindow: "1 minute" });

  app.setErrorHandler((err: unknown, _req, reply) => {
    if (err instanceof z.ZodError) return reply.status(400).send(fail("VALIDATION_ERROR", "Invalid request", err.issues));
    if (err instanceof PrefixError) return reply.status(400).send(fail("INVALID_PREFIX", err.message));
    if (err instanceof ApiError) return reply.status(err.statusCode).send(fail(err.code, err.message));
    const status = typeof err === "object" && err !== null && "statusCode" in err ? Number((err as { statusCode: unknown }).statusCode) : 500;
    if (status === 429) return reply.status(429).send(fail("RATE_LIMITED", "Too many requests"));
    if (status >= 400 && status < 500) return reply.status(status).send(fail("BAD_REQUEST", "The request could not be processed"));
    app.log.error(err);
    return reply.status(500).send(fail("INTERNAL_ERROR", "Unexpected error"));
  });

  // Every /api route needs a valid bearer token.
  app.addHook("onRequest", async (req: FastifyRequest, reply) => {
    if (!req.url.startsWith("/api/")) return;
    const header = req.headers.authorization ?? "";
    const token = header.startsWith("Bearer ") ? header.slice(7) : "";
    if (!token) return reply.status(401).send(fail("UNAUTHENTICATED", "Sign in required"));
    try {
      req.identity = await opts.verifyToken(token);
    } catch {
      return reply.status(401).send(fail("UNAUTHENTICATED", "Invalid or expired token"));
    }
  });

  // Hardening (M02.3): security headers on every answer; API answers are never cached or framed.
  app.addHook("onSend", async (req, reply, payload) => {
    reply.header("X-Content-Type-Options", "nosniff");
    reply.header("X-Frame-Options", "DENY");
    reply.header("Referrer-Policy", "no-referrer");
    reply.header("Cross-Origin-Resource-Policy", "same-origin");
    reply.header("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
    if (req.url.startsWith("/api/")) {
      reply.header("Cache-Control", "no-store");
      reply.header("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'");
    }
    if (req.protocol === "https") reply.header("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
    reply.removeHeader("X-Powered-By");
    return payload;
  });

  app.get("/health", async () => ({ status: "ok", service: "synecc-api" }));

  if (opts.db) { registerGovernance(app, opts.db); registerInventory(app, opts.db); registerConnectors(app, opts.db, opts.secretKey); registerAlerts(app, opts.db); registerReports(app, opts.db); registerSites(app, opts.db); registerAdmin(app, opts.db); registerSearch(app, opts.db); registerInsights(app, opts.db); }
  else app.get("/api/v1/me", async req => ({ identity: req.identity }));

  app.get("/api/v1/palettes", async () => ({ default: DEFAULT_PALETTE_ID, palettes: PALETTES }));

  // M11.1 subnet planner: pure calculation, no data is stored or sent to any platform.
  app.post("/api/v1/planner/plan", async req => {
    const body = planBody.parse(req.body);
    const container = parsePrefix(body.container);
    const used = body.used.map(u => parsePrefix(u, false));
    const plan = planSubnets(container, used, body.requests, body.nibbleAlign === undefined ? {} : { nibbleAlign: body.nibbleAlign });
    return {
      container: formatPrefix(container),
      allocations: plan.allocations.map(a => ({
        name: a.name,
        cidr: a.cidr,
        requestedHosts: a.requestedHosts,
        details: a.prefix.family === 4 ? ipv4Details(a.prefix) : null
      })),
      unallocated: plan.unallocated,
      remainingFree: plan.remainingFree.map(formatPrefix)
    };
  });

  return app;
}
