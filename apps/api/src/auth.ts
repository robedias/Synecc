/**
 * OIDC bearer-token verification (catalogue M02.1). Tokens are issued by Keycloak; the API trusts nothing else.
 * Identity only: what a person may see is decided by governance grants in the database (M03).
 */
import { createRemoteJWKSet, jwtVerify, type JWTPayload, type JWTVerifyGetKey } from "jose";

export interface Identity {
  subject: string;
  email: string | null;
  /** Keycloak's email_verified claim; only a verified email links a pre-registered person. */
  emailVerified: boolean;
  name: string | null;
  /** Identity-provider session (Keycloak sid claim), used to record sign-in and sign-out once per session. */
  sessionId?: string | null;
}

export type TokenVerifier = (token: string) => Promise<Identity>;

export interface OidcConfig {
  issuer: string;
  audience: string;
  /** Override for tests; defaults to the issuer's JWKS endpoint (Keycloak: /protocol/openid-connect/certs). */
  keys?: JWTVerifyGetKey;
}

export function oidcVerifier(cfg: OidcConfig): TokenVerifier {
  const keys = cfg.keys ?? createRemoteJWKSet(new URL(`${cfg.issuer.replace(/\/$/, "")}/protocol/openid-connect/certs`));
  return async token => {
    const { payload } = await jwtVerify(token, keys, { issuer: cfg.issuer, audience: cfg.audience, algorithms: ["RS256", "ES256"] });
    return toIdentity(payload);
  };
}

function toIdentity(p: JWTPayload): Identity {
  if (!p.sub) throw new Error("Token has no subject");
  const str = (v: unknown) => (typeof v === "string" ? v : null);
  return { subject: p.sub, email: str(p["email"])?.toLowerCase() ?? null, emailVerified: p["email_verified"] === true, name: str(p["name"]), sessionId: str(p["sid"]) };
}
