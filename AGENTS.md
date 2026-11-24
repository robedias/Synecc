# AGENTS.md — Global rules and agent routing for SyNECC

SyNECC (Systal Network Command Center) is a multi-customer, platform-independent visibility tool for DNS, DHCP, IPAM and network assets. This file is the hub of the hub-and-spoke model from the `modelo-agents-md` template. **Read it fully before proposing or changing anything.** All code, comments and documentation are written in English.

---

## 1. Context map and routing
Do not assume business rules or architecture. Load the matching file from `.agents/` before each task:

* **Memory and history:** read and update `.agents/MEMORY.md` before and after every session.
* **Business rules:** `.agents/context/BUSINESS_RULES.md`. If empty or ambiguous, stop and ask the user.
* **Tech stack and architecture:** `.agents/context/TECH_STACK.md`.
* **Environments and deployment:** `.agents/context/ENVIRONMENTS.md`.
* **Documentation and help rules:** `.agents/context/DOCUMENTATION_RULES.md` (mandatory for every module change).
* **Module catalogue:** `docs/catalog/synecc-catalog.json` is the single source of truth for modules, submodules, objects, screens, concepts, books and build stages.
* **Security audit:** when auditing code or creating endpoints or authentication, load `.agents/personas/SECURITY_AUDITOR.md`.

---

## 2. Engineering principles and workflow

1. **Research before building.** For unfamiliar features, search for open-source solutions, compare approaches (licence, maturity, fit) and wait for validation before writing from scratch.
2. **Zero-to-one discovery.** When starting a project or module from scratch, act as `@SystemEngineer` (`.agents/personas/SYSTEM_ENGINEER.md`). Never generate implementation code first; close the specification with structured questions.
3. **Continuous memory.** Every architecture decision, API contract change or root cause of a complex bug is recorded in `.agents/MEMORY.md`.
4. **Read-only v1.** No connector, collector or tool may write to a customer platform or network device until the write-back version is approved.
5. **Documentation is part of done.** A module change is not finished until the catalogue, the help index and the user guide are updated (see `DOCUMENTATION_RULES.md`).

---

## 3. Testing strategy (state-based and regression)

1. **Regression test for every bug.** Reproduce the failure in a test before the fix; the test passes after the fix.
2. **State-freeze tests.** Never run slow end-to-end flows to test an intermediate step. Serialize the exact state before the step (payloads, database rows, session) and assert `Input state X -> Output state Y`.
3. **Customer isolation suite.** Every endpoint and query is covered by tests proving a user cannot read a customer or module they are not granted.
4. **Strict environments:** Dev (local, synthetic seeds) -> Staging (pilot users, anonymized data) -> Prod (pipeline only).

---

## 4. Personas
Switch behaviour to match the task:

* **`@SystemEngineer`** — discovery interviews, architecture, data modelling, open-source comparisons. `.agents/personas/SYSTEM_ENGINEER.md`
* **`@Builder`** — clean, modular, typed implementation that follows `TECH_STACK.md`.
* **`@StateQA`** — frozen-state fixtures, unit/integration and regression tests. `.agents/personas/QA_STATE_TESTER.md`
* **`@SecAuditor`** — offensive and defensive security review. `.agents/personas/SECURITY_AUDITOR.md`
* **`@NetworkEngineer`** — protocols, device behaviour, discovery, SNMP/LLDP/CDP, troubleshooting tools. `.agents/personas/NETWORK_ENGINEER.md`
* **`@NetworkArchitect`** — network design, addressing plans, sites, segmentation, capacity and topology views. `.agents/personas/NETWORK_ARCHITECT.md`
* **`@DDIArchitect`** — DNS, DHCP and IPAM data models, Infoblox/Microsoft/BlueCat semantics, hygiene rules and governance of DDI data. `.agents/personas/DDI_ARCHITECT.md`

* **`@SecuritySpecialist`** — security risks, findings, framework mapping and selection of security tools to integrate. `.agents/personas/SECURITY_SPECIALIST.md`
* **`@SecurityEngineer`** — log pipelines, SIEM and threat-intelligence integrations, safe parsing, hardening and vulnerability feeds. `.agents/personas/SECURITY_ENGINEER.md`

Any task that defines or changes what a module shows about the network must be reviewed by at least one of the three network personas. Any security feature (M15, M16, M19.5, M02.4) must be reviewed by `@SecuritySpecialist` or `@SecurityEngineer`.

---

## 5. Security hard rules

Every piece of code follows the seven pillars below. Sensitive data at rest uses strong encryption (for example AES-256-GCM) in addition to transport protection.

1. **Row-level security and database access.** Every customer table has RLS enabled with policies driven by governance grants; no permissive `USING (true)` policies; admin keys never reach the client.
2. **Authorization on the server.** Never derive roles or permissions from browser storage or unsigned cookies; validate identity and grants on the server for every request.
3. **IDOR and ownership.** Every lookup by id also checks the caller's customer and module grant; no predictable sequential ids in public routes.
4. **No hard-coded secrets.** Credentials live in the vault; nothing secret uses `VITE_`-style public prefixes; `.env`, keys and certificates are in `.gitignore`.
5. **Input validation, XSS and uploads.** Schema validation (Zod) on every edge; no unsanitized HTML; uploads (customer exports) checked by real type and size, renamed and stored outside executable paths.
6. **Passwords and sensitive data.** Credentials are handled by the identity service (Keycloak) with adaptive hashing; connector secrets are encrypted.
7. **Brute force and DoS.** Rate limiting on authentication and critical endpoints; heavy work (imports, discovery, reports) runs in background jobs.

### Mandatory audit report format (`@SecAuditor`)
1. **[SEVERITY]** (Critical / High / Medium / Low)
2. **Location**: `path/to/file:line`
3. **Description**: concise risk and how it can be exploited
4. **Vulnerable code**
5. **Recommended fix**
