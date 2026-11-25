-- Synthetic Dev seed (AGENTS.md: Dev uses synthetic seeds only; no customer data).
-- Idempotent: safe to run more than once.
BEGIN;

INSERT INTO synecc.team (name, description, status)
SELECT v.name, v.description, v.status FROM (VALUES
  ('DDI Operations', 'Runs DNS, DHCP and IPAM for managed customers', 'active'),
  ('Network Architecture', 'Designs sites, addressing plans and segmentation', 'active'),
  ('Service Desk L2', 'Second-line support and change follow-up', 'active'),
  ('Security Operations', 'Log and threat monitoring', 'inactive')) AS v(name, description, status)
WHERE NOT EXISTS (SELECT 1 FROM synecc.team t WHERE t.owner_customer_id IS NULL AND lower(t.name) = lower(v.name));

INSERT INTO synecc.customer (code, name, status, platforms, owner_team_id) VALUES
  ('CTSO', 'Contoso Group', 'active', 'Infoblox NIOS, Microsoft IPAM', (SELECT id FROM synecc.team WHERE name = 'DDI Operations' AND owner_customer_id IS NULL)),
  ('FBKM', 'Fabrikam Media', 'active', 'Infoblox Universal DDI', (SELECT id FROM synecc.team WHERE name = 'Network Architecture' AND owner_customer_id IS NULL)),
  ('NWND', 'Northwind Retail', 'onboarding', 'Microsoft DNS/DHCP', (SELECT id FROM synecc.team WHERE name = 'Service Desk L2' AND owner_customer_id IS NULL))
ON CONFLICT (name) DO NOTHING;

INSERT INTO synecc.person (idp_subject, email, display_name, home_customer_id) VALUES
  ('pending:ana.ribeiro@systal.example', 'ana.ribeiro@systal.example', 'Ana Ribeiro', NULL),
  ('pending:james.okafor@systal.example', 'james.okafor@systal.example', 'James Okafor', NULL),
  ('pending:priya.nair@systal.example', 'priya.nair@systal.example', 'Priya Nair', NULL),
  ('pending:it.admin@contoso.example', 'it.admin@contoso.example', 'Contoso IT Admin', (SELECT id FROM synecc.customer WHERE code = 'CTSO'))
ON CONFLICT (email) DO NOTHING;

INSERT INTO synecc.team_member (team_id, person_id)
SELECT t.id, p.id FROM synecc.team t JOIN synecc.person p ON (t.name, p.email) IN (
  ('DDI Operations', 'ana.ribeiro@systal.example'), ('Network Architecture', 'james.okafor@systal.example'), ('Service Desk L2', 'priya.nair@systal.example'))
ON CONFLICT DO NOTHING;

INSERT INTO synecc.access_grant (customer_id, subject_team_id, role, modules)
SELECT c.id, t.id, 'operator', '{dns,dhcp,ipam}'
  FROM synecc.customer c, synecc.team t
 WHERE c.code IN ('CTSO', 'FBKM') AND t.name = 'DDI Operations'
   AND NOT EXISTS (SELECT 1 FROM synecc.access_grant g WHERE g.customer_id = c.id AND g.subject_team_id = t.id);

INSERT INTO synecc.access_grant (customer_id, subject_person_id, role, modules)
SELECT c.id, p.id, 'customer_admin', '{dns,dhcp,ipam}'
  FROM synecc.customer c JOIN synecc.person p ON p.email = 'it.admin@contoso.example'
 WHERE c.code = 'CTSO'
   AND NOT EXISTS (SELECT 1 FROM synecc.access_grant g WHERE g.customer_id = c.id AND g.subject_person_id = p.id);

COMMIT;
