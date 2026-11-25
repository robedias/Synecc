# Project memory

Agents read this file at the start of every session and update it at the end of relevant work.

---

## 1. Current state
- **2026-11-25:** pnpm 10.34.9, Docker Desktop and the Dev stack (PostgreSQL + Keycloak) running; new UI shell and CRUD engine built on synthetic demo data.
- **Phase:** P0 Foundation delivered 2026-11-24 (monorepo, prefix engine + planner, governance schema with RLS and isolation tests, palettes, API with OIDC check, web shell, Docker Compose + Keycloak realm, CI). Next: P1 (Keycloak login in the web app, governance API, connector framework, importers).
- **Last delivered (2026-11-24):** module catalogue (`docs/catalog/synecc-catalog.json`), build panel (`docs/panel/`), generated catalogue and help index, AGENTS.md and personas including Network Engineer, Network Architect and DDI Architect.
- **Pending:** Roberto's approval of the plan; choice of single-screen pattern; governance screen design; hosting; data path to customer platforms; list of devices to connect (to be marked by Roberto). Git: use GitHub Desktop's bundled git (`%LOCALAPPDATA%\GitHubDesktop\app-*\resources\app\git\cmd\git.exe`); no remote configured locally yet (GitHub repo renamed from DDI_tool to SYNECC).

---

## 2. Architecture decisions (ADRs)
* `2026-11-24` — **Decision:** SyNECC is a platform-independent visibility layer over all DNS, DHCP, IPAM and network asset data. **Reason:** Roberto. **Alternatives:** replace the DDI platforms (rejected).
* `2026-11-24` — **Decision:** one deployment, many customers; every object belongs to a customer; governance grants access per customer and per module to teams and people, Systal and customer staff. **Reason:** Roberto.
* `2026-11-24` — **Decision:** v1 is read-only (reports and dashboards); write-back is a later version. **Reason:** Roberto.
* `2026-11-24` — **Decision:** five palettes, default "SyNECC Command Console", switcher in the top-right corner. **Reason:** Roberto.
* `2026-11-24` — **Decision:** authentication independent of any platform; Keycloak proposed (awaiting approval). **Alternatives:** Authentik, Ory Kratos + Hydra, Better Auth.
* `2026-11-24` — **Decision:** the PRTG folder is out of scope. **Reason:** Roberto.
* `2026-11-24` — **Decision:** the module catalogue JSON is the single source of truth for the panel, the help index and the catalogue document. **Reason:** keep documentation in step with development.
* `2026-11-24` (review round 2) — **Decisions by Roberto:** Keycloak accepted subject to a security evaluation (M02.4); user settings with default time zone and world clocks (M02.5); Infoblox Universal DDI (CSP API) connector in the MVP (M04.7); new module M23 Serval ticketing; alert intake from mailboxes and Serval (M14.4); Word and HTML exports (M13); Security Specialist and Security Engineer personas; syslog at scale, regex/pattern analytics and support-bundle analyzer (M16.4-6); PRTG API integration (M17.4); DNS path tracer (M18.4); device licence and software lifecycle with vulnerability news (M19.5); presentation mode (M20.4); IPv4/IPv6 subnet engine and plan-to-change interface for M22 (M11.1, M11.4). **Proposal pending:** single-screen UI = dockable workbench frame (A) + linked widget grid (B) + map canvas (C).
* `2026-11-24` — **Note:** PRTG folder stays out of scope as a document source, but PRTG is now an integration target (M17.4).

---

* `2026-11-24` (P0) — **Decision:** npm workspaces instead of pnpm. **Reason:** pnpm is not installed; npm 11 ships with Node 24. **Alternative:** pnpm (can switch later).
* `2026-11-24` (P0) — **Decision:** plain ordered SQL migrations (`packages/db/migrations`) with a tiny runner; Drizzle postponed. **Reason:** RLS policies and SECURITY DEFINER functions are clearer in SQL. **Alternative:** Drizzle schema-first.
* `2026-11-24` (P0) — **Decision:** tests run on PGlite (PostgreSQL in WebAssembly), so the isolation suite needs no database server. **Reason:** Docker is not installed on the development machine; CI stays fast. Integration tests against real PostgreSQL 16 come with Docker in P1.
* `2026-11-24` (P0) — **Decision:** RLS model = `synecc.can_read(customer, module)` (SECURITY DEFINER) over `access_grant` (team or person, role, modules[], validity); app role `synecc_app` cannot read grants directly; request sets `synecc.person_id` with `set_config(..., true)` inside its transaction.
* `2026-11-25` — **Decision:** switch from npm to pnpm 10.34.9 (supersedes the npm-workspaces ADR). **Reason:** Roberto asked for pnpm from a trusted source avoiding vulnerable versions; 10.34.9 (npm registry, SLSA provenance from GitHub Actions) is past every published 10.x advisory, including GHSA-w8f5-6m3h-r453 (fixed 10.34.8); the 12.x line had fresh advisories in November 2026. `minimumReleaseAge` 7 days and `onlyBuiltDependencies: [esbuild]` added. Same day: zod 3 -> 4.6.7, vitest 2 -> 4.1.12, vite 5 -> 6.4.6, plugin-react 4 -> 5 to clear `pnpm audit` (was 15 findings, now 0).
* `2026-11-25` — **Decision:** Roberto rejected all three single-screen patterns (A, B, C).
* `2026-11-25` — **Decision (UI architecture, by Roberto):** hybrid persistent app shell with collapsible side navigation and a standard CRUD engine (data grid + drawer/modal). Shell: app switcher (3x3 grid, top left) swapping the sidebar per module context; top bar with breadcrumbs, Ctrl+K command palette, profile (theme, permissions) and notifications; sidebar collapsible to icons with hover popovers, accordion groups, favorites (max 5) and recents on top. Grid: instant search, column filters, advanced filter side panel, 10/25/50/100 rows, compact/comfortable density, checkbox bulk actions in a floating bar, Previous/Next inside the record. Button rules: Add = primary, top right, Alt+N; Edit = pencil in the last column (or double-click); View = eye when the role cannot edit; Delete = red bin, never direct, confirmation with impact acknowledgement. Form: fixed action bar, Save (Ctrl+S, toast), Save and new, Cancel (Esc) with unsaved-changes warning, Delete on the opposite side. **SyNECC interpretation:** CRUD applies to SyNECC's own records (governance, settings, later connectors); platform data (DNS, DHCP, IPAM, devices) always opens in view mode in v1. Implemented in `apps/web/src/{shell,crud,engine}`; catalogue M01.1 and M01.4 Built.
* `2026-11-25` — **Environment:** Docker Desktop 4.100.1 installed from desktop.docker.com (SHA-256 matched the winget manifest, Authenticode signed by Docker Inc), WSL 2 backend. Docker Desktop licence terms are accepted by Roberto, not by agents; large companies need a paid Docker subscription.
* `2026-11-25` (P1) — **Decision:** governance writes only by platform administrators, enforced twice: API pre-check (403) and PostgreSQL RLS policies (`is_platform_admin()`). Administrators do NOT see customer DDI data without a grant. Identity link: an admin pre-registers a person with `idp_subject = 'pending:<email>'`; `ensure_person()` links it at first sign-in only if Keycloak says `email_verified`. Admins cannot type a subject (policy + column privileges). Self-lockout blocked in the API.
* `2026-11-25` (P1) — **Decision:** append-only `audit_event` written by a SECURITY DEFINER trigger on every governance table; the app role can only SELECT (admins), never INSERT/UPDATE/DELETE.
* `2026-11-25` (P1) — **Decision:** web sign-in = oidc-client-ts (Apache-2.0) with authorization code + PKCE, tokens in sessionStorage; the redirect callback is memoised (React StrictMode runs effects twice and the code is single-use). Demo mode stays available in Dev builds only.
* `2026-11-25` (P1) — **Decision (Roberto):** correlate networks with CMDB endpoints and IPs with DNS A/PTR records → new M05.7 and M04.6 (CMDB connector, ServiceNow or CSV). Engine `correlate()` in ddi-model: longest-prefix index per (family, length), findings A_WITHOUT_PTR, PTR_WITHOUT_A, FORWARD_REVERSE_MISMATCH, OUTSIDE_SUBNETS, NOT_IN_IPAM, CMDB_NAME_MISMATCH.
* `2026-11-25` (P1) — **Decision:** importers produce a vendor-neutral snapshot with a ledger per record type (read = imported + merged + skipped); unsupported Infoblox grid configuration is counted as NOT_MODELLED, never dropped. Infoblox workbook is split to CSV by `scripts/xlsx_sheets_to_csv.py` (stdlib only; the vulnerable `xlsx` npm package is avoided). Dry runs on the real exports (2026-11-25): Infoblox 120,749 rows (117,011 imported, 3 merged, 3,735 skipped as config + 1 broken row); Microsoft 66,101 rows (43,769 imported, 2,097 merged duplicates across servers, 20,235 derived-file rows skipped); 0 rows unaccounted.
* `2026-11-25` (P1) — **Bug fixed:** enum arrays (synecc.module[]) do not bind or parse as JS arrays in PGlite/node-postgres; the API binds `string_to_array($n::text, ',')::synecc.module[]` and selects `modules::text[]`.
* `2026-11-24` (P0) — **Decision:** Keycloak pinned to 26.8.2 in Dev compose; realm `synecc` with brute-force protection, TOTP required, password policy, PKCE public web client, bearer-only API audience, no direct access grants, events on.

---

## 3. Critical bugs and regression tests
None yet.
