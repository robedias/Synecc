# Environments

| Environment | Purpose | Data | Access |
| :--- | :--- | :--- | :--- |
| Dev | Local work with Docker Compose (PostgreSQL, Keycloak, apps) | Synthetic seeds and anonymized fixtures only | Developers |
| Staging | Pilot validation with Systal users | Anonymized copy or pilot customer data with consent | Pilot users |
| Prod | Real customers | Customer data | Pipeline deploys only; no manual changes |

Hosting is not decided yet (Azure, another cloud or on-premises). Everything ships as containers so any choice works.

## Environment variables
| Variable | Dev | Staging | Prod | Exposed to the browser? |
| :--- | :--- | :--- | :--- | :--- |
| `DATABASE_URL` | local | staging DB | prod DB | Never |
| `OIDC_ISSUER_URL` | local Keycloak | staging realm | prod realm | Yes (public) |
| `OIDC_CLIENT_ID` | dev client | staging client | prod client | Yes (public) |
| `VAULT_ADDR` / vault token | dev vault | staging vault | prod vault | Never |
| `API_BASE_URL` | `http://localhost:3000/api` | staging URL | prod URL | Yes |
