# Tech stack and architecture (proposed, pending approval)

| Layer | Choice | Notes |
| :--- | :--- | :--- |
| Language / runtime | TypeScript (strict), Node.js 22 LTS | One language end to end |
| API | Fastify + Zod + generated OpenAPI | Validation on every edge |
| Database | PostgreSQL 16 (cidr/inet, GiST, row-level security) | Customer and module isolation in the database |
| ORM / migrations | Ordered SQL migrations (`packages/db/migrations`); Drizzle may be added for typed queries | RLS-friendly |
| Package manager | pnpm 10.34.9 workspaces (pinned via `packageManager`) | 7-day minimum release age; install scripts only for allow-listed packages; `pnpm audit` clean |
| Test database | PGlite (in-process PostgreSQL) for unit and isolation tests | Real PostgreSQL 16 in integration tests from P1 |
| Jobs | pg-boss | Imports, snapshots, discovery, reports |
| Identity | Keycloak (OIDC, MFA) | Platform-independent; awaiting approval |
| Frontend | React 18, Vite 6, lucide-react icons, plain CSS on palette tokens; own CRUD engine (`apps/web/src/engine`, `crud`, `shell`) | Persistent shell + collapsible sidebar + data grid/drawer (ADR 2026-11-25); TanStack Query and React Router arrive with the API in P1 |
| Secrets | Pluggable vault (HashiCorp Vault or cloud key vault) | Hosting-neutral |
| Discovery collector | Container per customer network, SNMPv3 read-only | Phase P4 |
| Testing | Vitest (unit, state-freeze), Playwright smoke tests | Isolation suite mandatory |
| Delivery | Docker images; Docker Compose in Dev | Hosting undecided |

## Conventions
- Monorepo: `apps/api`, `apps/worker`, `apps/web`, `packages/db`, `packages/ddi-model`, `packages/connectors`, `packages/ui`.
- Strict typing; no `any` without justification.
- Standard error format with code and message; no stack traces in production.
- Module data and documentation follow `.agents/context/DOCUMENTATION_RULES.md`.
