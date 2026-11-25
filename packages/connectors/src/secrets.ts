/**
 * Connector credentials at rest (AGENTS.md pillar 6): AES-256-GCM with a 32-byte key from SYNECC_SECRET_KEY
 * (base64). Format "v1:<iv b64>:<tag b64>:<ciphertext b64>". The key lives in the vault / environment, never in
 * the database or the repository. Plain secrets are never returned by the API.
 */
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

export function secretKey(env: Record<string, string | undefined> = process.env): Buffer {
  const raw = env.SYNECC_SECRET_KEY;
  if (!raw) throw new Error("SYNECC_SECRET_KEY is not set (32 random bytes, base64)");
  const key = Buffer.from(raw, "base64");
  if (key.length !== 32) throw new Error("SYNECC_SECRET_KEY must decode to 32 bytes");
  return key;
}

export function encryptSecret(plain: string, key: Buffer, context: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key, iv);
  c.setAAD(Buffer.from(context, "utf8")); // binds the secret to its connector: a copied ciphertext does not decrypt elsewhere
  const ct = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return `v1:${iv.toString("base64")}:${c.getAuthTag().toString("base64")}:${ct.toString("base64")}`;
}

export function decryptSecret(blob: string, key: Buffer, context: string): string {
  const [v, iv, tag, ct] = blob.split(":");
  if (v !== "v1" || !iv || !tag || !ct) throw new Error("Unknown secret format");
  const d = createDecipheriv("aes-256-gcm", key, Buffer.from(iv, "base64"));
  d.setAAD(Buffer.from(context, "utf8"));
  d.setAuthTag(Buffer.from(tag, "base64"));
  return Buffer.concat([d.update(Buffer.from(ct, "base64")), d.final()]).toString("utf8");
}
