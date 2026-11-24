<!-- GENERATED:START (from synecc-catalog.json; do not edit inside) -->
# M03 Governance

Decides who sees what: customers, teams, people and access grants per customer and per module, for Systal and customer staff.

*Phase P1 · Priority MVP*

## What you can do

- **Customers and onboarding** (Specified): Governance > Customers > New customer. The onboarding checklist shows what is still missing before data appears.
- **Teams and people** (Specified): Governance > Teams. Add people to a team; the team's grants apply to every member.
- **Access matrix** (Specified): Governance > Access matrix. Pick a team or person, a customer, a role and the modules. Use Preview to see exactly what that person will see.
- **Access review** (Not started): Run an access review each quarter; owners confirm or remove each grant.

## Where the data comes from

- **PostgreSQL**: Grants drive row-level security policies on every customer table.
- **Audit**: Every grant change is written to the audit log.

## Before you start

- Identity (M02)
- Database with RLS (P0)

## Terms

Multi-tenancy, Role-based access control, Attribute scope (customer x module), Least privilege, Separation of duties, Row-level security.
<!-- GENERATED:END -->

## How-to

_To be written when the module is built._
