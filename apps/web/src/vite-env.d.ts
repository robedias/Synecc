/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** OIDC issuer, for example http://localhost:8080/realms/synecc. Public value, not a secret. */
  readonly VITE_OIDC_AUTHORITY?: string;
  /** Public OIDC client id (PKCE, no secret). */
  readonly VITE_OIDC_CLIENT_ID?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
