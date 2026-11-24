<!-- GENERATED:START (from synecc-catalog.json; do not edit inside) -->
# M02 Identity and access

Platform-independent login for Systal staff and customer staff, with MFA, sessions and profile.

*Phase P1 · Priority MVP*

## What you can do

- **Login and MFA** (Specified): Sign in with your SyNECC account. On first login you enrol an authenticator app; it is required for every role.
- **Profile** (Specified): Open your initials (top right) to change your profile, palette, time zone and to sign out other sessions.
- **Platform hardening** (Not started): Platform admins set session and password policies here.
- **Keycloak security evaluation and hardening** (Specified): Shows the result of the identity security review and the hardening controls in force.
- **User settings and world clocks** (Specified): Profile > Settings sets your default time zone. Click the clock in the top bar to add clocks for other zones or convert a time between zones.

## Where the data comes from

- **Keycloak**: OpenID Connect authorization code flow with PKCE; Keycloak holds credentials and MFA.
- **Microsoft Entra ID (optional)**: Optional identity brokering later; never required.
- **Governance**: The identity proves who the person is; governance decides what they may see.

## Before you start

- Approve Keycloak (open question)
- Container runtime in Dev

## Terms

Authentication vs authorization, OpenID Connect, MFA (TOTP, WebAuthn), Session management, Brute-force protection, IANA time zone database, Daylight saving rules.
<!-- GENERATED:END -->

## How-to

_To be written when the module is built._
