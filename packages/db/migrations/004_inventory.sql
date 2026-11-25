-- SyNECC 004: imported DDI inventory per customer (catalogue M04, M05, M06, M07) and import runs.
-- Rows are written only by the import job (owner connection); the application role reads them through RLS,
-- per customer AND module: IPAM tables need 'ipam', DHCP ranges need 'dhcp', DNS tables need 'dns'.

-- ---------- Import runs ----------
CREATE TABLE synecc.import_run (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id   uuid NOT NULL REFERENCES synecc.customer(id) ON DELETE CASCADE,
  source        text NOT NULL CHECK (length(source) BETWEEN 3 AND 200),   -- platform:label, for example 'microsoft-ipam:nortura'
  platform      text NOT NULL CHECK (platform IN ('infoblox-nios', 'infoblox-uddi', 'microsoft-ipam')),
  started_at    timestamptz NOT NULL DEFAULT now(),
  finished_at   timestamptz,
  status        text NOT NULL DEFAULT 'running' CHECK (status IN ('running', 'succeeded', 'failed')),
  stats         jsonb NOT NULL DEFAULT '{}',
  issue_counts  jsonb NOT NULL DEFAULT '{}',
  totals        jsonb NOT NULL DEFAULT '{}'
);
CREATE INDEX import_run_customer_idx ON synecc.import_run (customer_id, started_at DESC);

-- ---------- Subnets (extends the table from 001) ----------
ALTER TABLE synecc.ipam_subnet
  ADD COLUMN kind text NOT NULL DEFAULT 'network' CHECK (kind IN ('network', 'container')),
  ADD COLUMN view text NOT NULL DEFAULT '',
  ADD COLUMN vlan text,
  ADD COLUMN comment text,
  ADD COLUMN attributes jsonb NOT NULL DEFAULT '{}',
  ADD COLUMN import_run_id uuid REFERENCES synecc.import_run(id) ON DELETE SET NULL;
ALTER TABLE synecc.ipam_subnet DROP CONSTRAINT ipam_subnet_customer_id_source_network_key;
ALTER TABLE synecc.ipam_subnet ADD CONSTRAINT ipam_subnet_unique UNIQUE (customer_id, source, view, network);
CREATE INDEX ipam_subnet_network_gist ON synecc.ipam_subnet USING gist (network inet_ops);

-- ---------- Ranges (DHCP scopes, exclusions, reserved and IPAM ranges) ----------
CREATE TABLE synecc.ddi_range (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id   uuid NOT NULL REFERENCES synecc.customer(id) ON DELETE CASCADE,
  source        text NOT NULL,
  kind          text NOT NULL CHECK (kind IN ('dhcp', 'reserved', 'exclusion', 'ipam')),
  start_ip      inet NOT NULL,
  end_ip        inet NOT NULL,
  name          text,
  scope         text,
  view          text NOT NULL DEFAULT '',
  servers       text[] NOT NULL DEFAULT '{}',
  import_run_id uuid REFERENCES synecc.import_run(id) ON DELETE SET NULL,
  CHECK (family(start_ip) = family(end_ip) AND start_ip <= end_ip)
);
CREATE INDEX ddi_range_customer_idx ON synecc.ddi_range (customer_id, source);

-- ---------- Addresses (IPAM records, fixed addresses, host addresses, DHCP reservations) ----------
CREATE TABLE synecc.ipam_address (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id   uuid NOT NULL REFERENCES synecc.customer(id) ON DELETE CASCADE,
  source        text NOT NULL,
  ip            inet NOT NULL,
  kind          text NOT NULL CHECK (kind IN ('fixed', 'host', 'reservation', 'ipam')),
  mac           text CHECK (mac IS NULL OR mac ~ '^([0-9a-f]{2}:){5}[0-9a-f]{2}$'),
  hostname      text,
  view          text NOT NULL DEFAULT '',
  state         text,
  comment       text,
  import_run_id uuid REFERENCES synecc.import_run(id) ON DELETE SET NULL
);
CREATE INDEX ipam_address_customer_idx ON synecc.ipam_address (customer_id, source);
CREATE INDEX ipam_address_ip_gist ON synecc.ipam_address USING gist (ip inet_ops);

-- ---------- DNS ----------
CREATE TABLE synecc.dns_zone (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id   uuid NOT NULL REFERENCES synecc.customer(id) ON DELETE CASCADE,
  source        text NOT NULL,
  fqdn          text NOT NULL,
  kind          text NOT NULL CHECK (kind IN ('authoritative', 'forward', 'delegated', 'reverse', 'conditional-forwarder', 'stub')),
  view          text NOT NULL DEFAULT '',
  signed        boolean,
  import_run_id uuid REFERENCES synecc.import_run(id) ON DELETE SET NULL
);
CREATE INDEX dns_zone_customer_idx ON synecc.dns_zone (customer_id, source);

CREATE TABLE synecc.dns_record (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id   uuid NOT NULL REFERENCES synecc.customer(id) ON DELETE CASCADE,
  source        text NOT NULL,
  name          text NOT NULL,           -- owner name, lower case, no trailing dot
  type          text NOT NULL CHECK (type ~ '^[A-Z0-9]{1,10}$'),
  value         text NOT NULL,
  ip            inet,                    -- A/AAAA value, or the address a PTR owner name stands for (for correlation)
  zone          text,
  view          text NOT NULL DEFAULT '',
  ttl           text,
  servers       text[] NOT NULL DEFAULT '{}',
  import_run_id uuid REFERENCES synecc.import_run(id) ON DELETE SET NULL
);
CREATE INDEX dns_record_customer_idx ON synecc.dns_record (customer_id, source);
CREATE INDEX dns_record_ip_gist ON synecc.dns_record USING gist (ip inet_ops) WHERE ip IS NOT NULL;
CREATE INDEX dns_record_name_idx ON synecc.dns_record (customer_id, name);

-- ---------- Row-level security ----------
ALTER TABLE synecc.import_run ENABLE ROW LEVEL SECURITY;
CREATE POLICY import_run_read ON synecc.import_run FOR SELECT TO synecc_app USING (synecc.can_see_customer(customer_id) OR synecc.is_platform_admin());
ALTER TABLE synecc.ddi_range ENABLE ROW LEVEL SECURITY;
CREATE POLICY ddi_range_read ON synecc.ddi_range FOR SELECT TO synecc_app USING (synecc.can_read(customer_id, CASE WHEN kind = 'ipam' THEN 'ipam'::synecc.module ELSE 'dhcp'::synecc.module END));
ALTER TABLE synecc.ipam_address ENABLE ROW LEVEL SECURITY;
CREATE POLICY ipam_address_read ON synecc.ipam_address FOR SELECT TO synecc_app USING (synecc.can_read(customer_id, 'ipam'));
ALTER TABLE synecc.dns_zone ENABLE ROW LEVEL SECURITY;
CREATE POLICY dns_zone_read ON synecc.dns_zone FOR SELECT TO synecc_app USING (synecc.can_read(customer_id, 'dns'));
ALTER TABLE synecc.dns_record ENABLE ROW LEVEL SECURITY;
CREATE POLICY dns_record_read ON synecc.dns_record FOR SELECT TO synecc_app USING (synecc.can_read(customer_id, 'dns'));

GRANT SELECT ON synecc.import_run, synecc.ddi_range, synecc.ipam_address, synecc.dns_zone, synecc.dns_record TO synecc_app;
