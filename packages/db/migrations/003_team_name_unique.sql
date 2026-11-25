-- SyNECC 003: Systal team names must be unique too. UNIQUE (owner_customer_id, name) in 001 does not
-- catch them, because NULL owner values never conflict with each other.
CREATE UNIQUE INDEX team_systal_name_uq ON synecc.team (lower(name)) WHERE owner_customer_id IS NULL;
CREATE UNIQUE INDEX team_customer_name_uq ON synecc.team (owner_customer_id, lower(name)) WHERE owner_customer_id IS NOT NULL;
