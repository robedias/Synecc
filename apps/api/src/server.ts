import { buildApp } from "./app.js";
import { oidcVerifier } from "./auth.js";
import { pgDatabase } from "./db.js";
import { secretKey } from "@synecc/connectors";

function required(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Missing environment variable ${name} (see .env.example)`);
  return v;
}

const app = await buildApp({
  logger: true,
  db: pgDatabase(required("DATABASE_URL")),
  secretKey: process.env.SYNECC_SECRET_KEY ? secretKey() : undefined,
  verifyToken: oidcVerifier({ issuer: required("OIDC_ISSUER_URL"), audience: required("OIDC_AUDIENCE") })
});

const port = Number(process.env.API_PORT ?? 3000);
await app.listen({ port, host: process.env.API_HOST ?? "127.0.0.1" });
