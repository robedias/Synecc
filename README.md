# SyNECC — Systal Network Command Center

One correlated, read-only view of DNS, DHCP, IPAM and network assets across every customer and platform (Infoblox NIOS and Universal DDI, Microsoft DNS/DHCP/IPAM, later BlueCat, BIND, cloud DNS and device data), so network architects can decide how to grow networks and sites.

Start with `AGENTS.md` (rules for people and AI agents) and the build panel `docs/panel/index.html`.

## Repository layout

| Path | What it holds |
| :--- | :--- |
| `AGENTS.md`, `.agents/` | Agent rules, memory (ADRs), business rules, tech stack, environments, personas |
| `apps/api` | Fastify API: OIDC token check (Keycloak), rate limits, subnet planner endpoint |
| `apps/web` | React app: shell, customer switcher, palette dropdown, world clocks, subnet planner |
| `apps/worker` | Background jobs (imports, snapshots, discovery) — stub in P0 |
| `packages/ddi-model` | IPv4/IPv6 prefix engine and best-fit subnet planner |
| `packages/db` | SQL migrations: governance (customers, teams, people, grants) with row-level security |
| `packages/ui` | Five palettes as design tokens, WCAG contrast checks |
| `infra/` | Docker Compose (PostgreSQL 16, Keycloak) and the hardened `synecc` realm |
| `docs/` | Module catalogue, build panel, help index, user guide, design references |

## Run it locally

Requires Node.js 22 or later and pnpm 10.34.9 (pinned in `package.json`; install with `npm install -g pnpm@10.34.9`). Do not use older pnpm releases: versions before 10.34.8 have published path-traversal and secret-exfiltration advisories. Docker Desktop is needed only for PostgreSQL and Keycloak.

```powershell
pnpm install
pnpm test           # unit, state-freeze, customer-isolation and palette tests (no database server needed)
pnpm run typecheck
pnpm run lint
pnpm audit          # must report no known vulnerabilities
pnpm run dev:web    # http://localhost:5173 (subnet planner works without the API)
```

`pnpm-workspace.yaml` refuses packages published less than 7 days ago and only lets `esbuild` run install scripts (supply-chain hardening).

Full stack (Docker): copy `.env.example` to `.env`, fill the secrets, then

```powershell
docker compose -f infra/docker-compose.yml --env-file .env up -d
pnpm run db:migrate   # applies packages/db/migrations to the Compose PostgreSQL
pnpm run db:seed-dev  # synthetic customers, teams, people and grants (needs SYNECC_ENV=dev in .env)
pnpm run db:make-admin you@systal.example   # first platform administrator (linked at first sign-in)
pnpm run db:seed-demo                        # full fake dataset: 8 companies, 2 platforms each, ~830k records, injected network issues
pnpm run capacity:snapshot                   # refresh the Build Panel Capacity tab (docs/panel/capacity.json)
pnpm run dev:api      # http://127.0.0.1:3000/health; /api/* requires a token from the synecc realm
pnpm run dev:web      # http://localhost:5173 -> Sign in (Keycloak) or "Explore with demo data"
```

Sign-in uses Keycloak (authorization code + PKCE). Create your user in the Keycloak admin console (realm `synecc`, http://localhost:8080/admin) with a verified email; new users must set up TOTP at first sign-in. What a person can see is decided by governance grants in PostgreSQL, never by the token.

## Importing platform data

Customer exports never enter the repository (`.gitignore` blocks `*.xlsx`, `*.pbix` and `data/customer-exports/`).

```powershell
# Parse only, print counts and issue codes (no record values); add --correlate for M05.7 finding counts
pnpm run import:dry-run microsoft "<IPAM export folder>"
python -I scripts/xlsx_sheets_to_csv.py "<Infoblox workbook.xlsx>" "<folder outside the repo>"
pnpm run import:dry-run infoblox "<folder>\<sheet>.csv"
# Load into one customer (replaces the previous snapshot of the same source). Dev accepts synthetic data only.
pnpm run import:load <customer code> microsoft "<IPAM export folder>" --source microsoft-ipam:<label>
```

## Live connectors (read-only)

Add connectors in **Administration > Integration > Connectors** (platform administrators): Infoblox NIOS (WAPI, read-only API user), Infoblox Universal DDI (read-only API key) or Microsoft DHCP/DNS/IPAM through `scripts/collectors/microsoft-ddi-collector.ps1` (Get-* cmdlets only) writing to a drop folder. Credentials are encrypted with `SYNECC_SECRET_KEY` (32 random bytes, base64) and never shown again.

```powershell
pnpm run worker      # runs due connectors every minute (add -- --once for a single pass)
```

## Documentation

Every module change updates `docs/catalog/synecc-catalog.json` and runs `npm run catalog`, which regenerates the build panel data, `docs/catalog/CATALOG.md`, `docs/help/HELP_INDEX.md` and `docs/user-guide/`. See `.agents/context/DOCUMENTATION_RULES.md`.
