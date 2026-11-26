<!-- GENERATED:START (from synecc-catalog.json; do not edit inside) -->
# M03 Governance

Decides who sees what: customers, teams, people and access grants per customer and per module, for Systal and customer staff.

*Phase P1 · Priority MVP*

## What you can do

- **Customers and onboarding** (Built): Governance > Customers > New customer. The onboarding checklist shows what is still missing before data appears.
- **Teams and people** (Built): Governance > Teams. Add people to a team; the team's grants apply to every member.
- **Access matrix** (Built): Governance > Access matrix. Pick a team or person, a customer, a role and the modules. Use Preview to see exactly what that person will see.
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

### Give a team or a person access (M03.3)

1. Open **Governance > Directory > Teams** (or **People**) and open the team or person.
2. The **Access** section at the bottom lists every grant: customer, modules, role, validity and state.
3. Platform administrators click **Grant access**, choose the customer and role, tick the **modules** (DNS, DHCP, IPAM, Devices, Audit, Planning, Reports, Alerts, Security, Logs, Tickets), set optional dates and click **Grant**. The pencil changes a grant; the bin revokes it after a confirmation.
4. **Governance > Access > Access grants** lists every grant of every team and person, with the same module checkboxes in its form.
5. Changes apply on the person's next request. A team grant applies to every member of the team.
