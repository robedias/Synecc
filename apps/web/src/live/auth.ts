/**
 * Sign-in with Keycloak (catalogue M02.1): OpenID Connect authorization code flow with PKCE (S256).
 * The web app holds no secret. Tokens live in sessionStorage for the tab only and renew with the refresh token.
 * Roles and customer access are never read from the token or the browser: the API asks the database.
 */
import { UserManager, WebStorageStateStore, type User } from "oidc-client-ts";

const authority = import.meta.env.VITE_OIDC_AUTHORITY;
const clientId = import.meta.env.VITE_OIDC_CLIENT_ID;

export const authConfigured = Boolean(authority && clientId);

let manager: UserManager | undefined;
export function userManager(): UserManager {
  if (!authority || !clientId) throw new Error("Sign-in is not configured (VITE_OIDC_AUTHORITY, VITE_OIDC_CLIENT_ID)");
  manager ??= new UserManager({
    authority,
    client_id: clientId,
    redirect_uri: `${window.location.origin}/`,
    post_logout_redirect_uri: `${window.location.origin}/`,
    response_type: "code",
    scope: "openid profile email",
    userStore: new WebStorageStateStore({ store: window.sessionStorage }),
    automaticSilentRenew: true
  });
  return manager;
}

let restoring: Promise<User | null> | undefined;

/**
 * Completes a sign-in redirect if the URL carries one, then returns the current user (or null).
 * Memoised: the one-time authorization code must be exchanged exactly once, even when React runs effects twice.
 */
export function restoreSession(): Promise<User | null> {
  restoring ??= doRestore();
  return restoring;
}

async function doRestore(): Promise<User | null> {
  const um = userManager();
  const url = new URL(window.location.href);
  if (url.searchParams.has("code") && url.searchParams.has("state")) {
    const user = await um.signinRedirectCallback();
    // Remove the one-time code from the address bar and history.
    window.history.replaceState({}, document.title, url.pathname);
    return user;
  }
  const user = await um.getUser();
  if (user && !user.expired) return user;
  // Access tokens live 5 minutes; renew with the refresh token while the Keycloak session is still valid.
  if (user?.refresh_token) {
    try { return await um.signinSilent(); } catch { await um.removeUser(); }
  }
  return null;
}

export const signIn = () => userManager().signinRedirect();
export const signOut = () => userManager().signoutRedirect();
