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

Requires Node.js 22 or later. Docker is needed only for PostgreSQL and Keycloak.

```powershell
npm install
npm test            # unit, state-freeze, customer-isolation and palette tests (no database server needed)
npm run typecheck
npm run lint
npm run dev:web     # http://localhost:5173 (subnet planner works without the API)
```

Full stack (Docker): copy `.env.example` to `.env`, fill the secrets, then

```powershell
docker compose -f infra/docker-compose.yml --env-file .env up -d
npm run dev:api
```

## Documentation

Every module change updates `docs/catalog/synecc-catalog.json` and runs `npm run catalog`, which regenerates the build panel data, `docs/catalog/CATALOG.md`, `docs/help/HELP_INDEX.md` and `docs/user-guide/`. See `.agents/context/DOCUMENTATION_RULES.md`.
