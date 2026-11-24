-- SyNECC 001: governance core with row-level security (catalogue M03).
-- Every customer-owned row is readable only through an access grant for that customer AND module.
-- The application connects as role synecc_app (never superuser, never table owner) and sets
-- synecc.person_id per request (SET LOCAL inside the request transaction).

CREATE SCHEMA IF NOT EXISTS synecc;

DO $$ BEGIN
  CREATE ROLE synecc_app NOLOGIN;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE TYPE synecc.module AS ENUM ('dns', 'dhcp', 'ipam', 'devices', 'audit', 'planning', 'reports', 'alerts', 'security', 'logs', 'tickets');
CREATE TYPE synecc.grant_role AS ENUM ('viewer', 'operator', 'auditor', 'customer_admin');

CREATE TABLE synecc.customer (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name        text NOT NULL UNIQUE,
  status      text NOT NULL DEFAULT 'onboarding' CHECK (status IN ('onboarding', 'active', 'suspended')),
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE synecc.person (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  idp_subject        text NOT NULL UNIQUE,            -- Keycloak "sub" claim
  email              text NOT NULL UNIQUE CHECK (email = lower(email)),
  display_name       text NOT NULL,
  home_customer_id   uuid REFERENCES synecc.customer(id),  -- NULL = Systal staff
  is_platform_admin  boolean NOT NULL DEFAULT false,  -- manages governance; still needs grants to see customer data
  time_zone          text NOT NULL DEFAULT 'UTC',     -- IANA name (M02.5)
  palette            text NOT NULL DEFAULT 'synecc-command-console',
  created_at         timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE synecc.team (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name               text NOT NULL,
  owner_customer_id  uuid REFERENCES synecc.customer(id),  -- NULL = Systal team
  UNIQUE (owner_customer_id, name)
);

CREATE TABLE synecc.team_member (
  team_id    uuid NOT NULL REFERENCES synecc.team(id) ON DELETE CASCADE,
  person_id  uuid NOT NULL REFERENCES synecc.person(id) ON DELETE CASCADE,
  PRIMARY KEY (team_id, person_id)
);

CREATE TABLE synecc.access_grant (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id        uuid NOT NULL REFERENCES synecc.customer(id) ON DELETE CASCADE,
  subject_person_id  uuid REFERENCES synecc.person(id) ON DELETE CASCADE,
  subject_team_id    uuid REFERENCES synecc.team(id) ON DELETE CASCADE,
  role               synecc.grant_role NOT NULL,
  modules            synecc.module[] NOT NULL CHECK (cardinality(modules) > 0),
  valid_from         timestamptz NOT NULL DEFAULT now(),
  valid_to           timestamptz,
  created_at         timestamptz NOT NULL DEFAULT now(),
  CHECK ((subject_person_id IS NULL) <> (subject_team_id IS NULL)),
  CHECK (valid_to IS NULL OR valid_to > valid_from)
);
CREATE INDEX access_grant_customer_idx ON synecc.access_grant (customer_id);
CREATE INDEX access_grant_person_idx ON synecc.access_grant (subject_person_id);
CREATE INDEX access_grant_team_idx ON synecc.access_grant (subject_team_id);

-- The person behind the current request; NULL when not set (then nothing is visible).
CREATE FUNCTION synecc.current_person() RETURNS uuid
LANGUAGE sql STABLE AS $$
  SELECT nullif(current_setting('synecc.person_id', true), '')::uuid
$$;

-- True when the current person holds a valid grant (direct or through a team) on the customer for the module.
CREATE FUNCTION synecc.can_read(p_customer uuid, p_module synecc.module) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = synecc, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1
    FROM synecc.access_grant g
    WHERE g.customer_id = p_customer
      AND p_module = ANY (g.modules)
      AND g.valid_from <= now()
      AND (g.valid_to IS NULL OR g.valid_to > now())
      AND (
        g.subject_person_id = synecc.current_person()
        OR g.subject_team_id IN (SELECT tm.team_id FROM synecc.team_member tm WHERE tm.person_id = synecc.current_person())
      )
  )
$$;

-- True when the current person holds any valid grant on the customer (used for the customer list itself).
CREATE FUNCTION synecc.can_see_customer(p_customer uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = synecc, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1
    FROM synecc.access_grant g
    WHERE g.customer_id = p_customer
      AND g.valid_from <= now()
      AND (g.valid_to IS NULL OR g.valid_to > now())
      AND (
        g.subject_person_id = synecc.current_person()
        OR g.subject_team_id IN (SELECT tm.team_id FROM synecc.team_member tm WHERE tm.person_id = synecc.current_person())
      )
  )
$$;

ALTER TABLE synecc.customer ENABLE ROW LEVEL SECURITY;
CREATE POLICY customer_read ON synecc.customer FOR SELECT TO synecc_app USING (synecc.can_see_customer(id));

-- First customer-owned DDI table, so the isolation suite exercises a real module scope.
CREATE TABLE synecc.ipam_subnet (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id   uuid NOT NULL REFERENCES synecc.customer(id) ON DELETE CASCADE,
  source        text NOT NULL,              -- platform instance and view, for example 'infoblox:GroupM/default'
  network       cidr NOT NULL,
  name          text,
  created_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (customer_id, source, network)     -- the same CIDR may exist in another view or platform
);
CREATE INDEX ipam_subnet_customer_idx ON synecc.ipam_subnet (customer_id);

ALTER TABLE synecc.ipam_subnet ENABLE ROW LEVEL SECURITY;
CREATE POLICY ipam_subnet_read ON synecc.ipam_subnet FOR SELECT TO synecc_app USING (synecc.can_read(customer_id, 'ipam'));

-- The application role reads through RLS only; governance tables are managed by the admin API with its own role.
GRANT USAGE ON SCHEMA synecc TO synecc_app;
GRANT SELECT ON synecc.customer, synecc.ipam_subnet TO synecc_app;
GRANT EXECUTE ON FUNCTION synecc.current_person(), synecc.can_read(uuid, synecc.module), synecc.can_see_customer(uuid) TO synecc_app;
