-- SyNECC 016: sites and locations (catalogue M09.2, M05.8), network attributes, VLANs (M09.4),
-- DHCP options (M06.3) and DHCP leases (M06.5), and sign-in / sign-out in the audit trail (M16.2).
--
-- Location comes from the attributes every platform already carries: Infoblox extensible attributes, Universal DDI
-- tags, Microsoft IPAM custom fields, CMDB fields and discovery. `location_attribute` maps those names to SyNECC's
-- levels (Region > Country > State > City > Site, plus Building and Address). The import job then correlates every
-- object of a customer with its site: subnets (own attributes, else inherited from the closest container), devices
-- (own site, else the subnet of their management address), DHCP ranges, options and leases (their subnet),
-- interfaces (their device) and VLANs (subnets and interfaces). Read-only towards the platforms, like everything in v1.

-- ---------- Attribute names that carry location ----------
CREATE TABLE synecc.location_attribute (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id uuid REFERENCES synecc.customer(id) ON DELETE CASCADE,   -- NULL = default for every customer
  attribute   text NOT NULL CHECK (length(btrim(attribute)) BETWEEN 1 AND 100),
  level       text NOT NULL CHECK (level IN ('region', 'country', 'state', 'city', 'site', 'building', 'address')),
  priority    smallint NOT NULL DEFAULT 100 CHECK (priority BETWEEN 0 AND 1000)  -- lower wins when two names map to one level
);
CREATE UNIQUE INDEX location_attribute_unique ON synecc.location_attribute
  (coalesce(customer_id, '00000000-0000-0000-0000-000000000000'::uuid), lower(btrim(attribute)));

INSERT INTO synecc.location_attribute (attribute, level, priority) VALUES
  ('Region', 'region', 10), ('Geo', 'region', 20), ('Area', 'region', 30),
  ('Country', 'country', 10), ('CountryCode', 'country', 20), ('Country_Code', 'country', 20),
  ('State', 'state', 10), ('Province', 'state', 20), ('StateProvince', 'state', 20), ('County', 'state', 30),
  ('City', 'city', 10), ('Town', 'city', 20), ('Locality', 'city', 30),
  ('Site', 'site', 10), ('SiteName', 'site', 20), ('Site_Name', 'site', 20), ('SiteCode', 'site', 30), ('Site_ID', 'site', 30), ('Location', 'site', 40),
  ('Building_ID', 'building', 10), ('BuildingID', 'building', 10), ('Building', 'building', 20),
  ('Site_Address', 'address', 10), ('SiteAddress', 'address', 10), ('Address', 'address', 20), ('Street_Address', 'address', 30);

-- Names that apply to one customer: that customer's own names replace a default with the same name.
CREATE FUNCTION synecc.location_map(p_customer uuid) RETURNS TABLE (attr text, level text, rank integer)
LANGUAGE sql STABLE SET search_path = synecc, pg_temp AS $$
  SELECT lower(btrim(m.attribute)), m.level, (CASE WHEN m.customer_id IS NULL THEN 1000 ELSE 0 END + m.priority)::int
    FROM synecc.location_attribute m
   WHERE m.customer_id = p_customer
      OR (m.customer_id IS NULL AND NOT EXISTS (
            SELECT 1 FROM synecc.location_attribute c
             WHERE c.customer_id = p_customer AND lower(btrim(c.attribute)) = lower(btrim(m.attribute))))
$$;

ALTER TABLE synecc.location_attribute ENABLE ROW LEVEL SECURITY;
CREATE POLICY location_attribute_read ON synecc.location_attribute FOR SELECT TO synecc_app
  USING (customer_id IS NULL OR (SELECT synecc.is_platform_admin()) OR customer_id = ANY ((SELECT synecc.visible_customers())::uuid[]));
CREATE POLICY location_attribute_write ON synecc.location_attribute FOR ALL TO synecc_app
  USING ((SELECT synecc.is_platform_admin())) WITH CHECK ((SELECT synecc.is_platform_admin()));
GRANT SELECT, INSERT, UPDATE, DELETE ON synecc.location_attribute TO synecc_app;

-- ---------- Sites ----------
CREATE TABLE synecc.site (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id  uuid NOT NULL REFERENCES synecc.customer(id) ON DELETE CASCADE,
  key          text NOT NULL,             -- name folded for matching: "Site 001", "SITE-001" and "site_001" are one site
  name         text NOT NULL,
  region       text,
  country      text,
  state        text,
  city         text,
  address      text,
  buildings    text[] NOT NULL DEFAULT '{}',
  sources      text[] NOT NULL DEFAULT '{}',
  conflicts    jsonb NOT NULL DEFAULT '{}',   -- level -> the different values found on the site's objects
  refreshed_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (customer_id, key)
);

CREATE FUNCTION synecc.site_key(p_name text) RETURNS text
LANGUAGE sql IMMUTABLE AS $$ SELECT nullif(lower(regexp_replace(btrim(p_name), '[[:space:]_.-]+', '', 'g')), '') $$;

ALTER TABLE synecc.ipam_subnet ADD COLUMN location jsonb NOT NULL DEFAULT '{}', ADD COLUMN site_id uuid REFERENCES synecc.site(id) ON DELETE SET NULL;
ALTER TABLE synecc.device ADD COLUMN location jsonb NOT NULL DEFAULT '{}', ADD COLUMN site_id uuid REFERENCES synecc.site(id) ON DELETE SET NULL,
  ADD COLUMN mgmt_subnet_id uuid;
ALTER TABLE synecc.ddi_range ADD COLUMN subnet_id uuid, ADD COLUMN site_id uuid REFERENCES synecc.site(id) ON DELETE SET NULL;
CREATE INDEX ipam_subnet_site_idx ON synecc.ipam_subnet (site_id);
CREATE INDEX device_site_idx ON synecc.device (site_id);
CREATE INDEX ddi_range_site_idx ON synecc.ddi_range (site_id);
CREATE INDEX ddi_range_subnet_idx ON synecc.ddi_range (subnet_id);

-- ---------- VLANs (rebuilt per customer by refresh_sites) ----------
CREATE TABLE synecc.vlan (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id uuid NOT NULL REFERENCES synecc.customer(id) ON DELETE CASCADE,
  site_id     uuid REFERENCES synecc.site(id) ON DELETE CASCADE,
  vlan_id     text NOT NULL,
  name        text,
  subnets     integer NOT NULL DEFAULT 0,
  interfaces  integer NOT NULL DEFAULT 0,
  devices     integer NOT NULL DEFAULT 0
);
CREATE INDEX vlan_customer_idx ON synecc.vlan (customer_id, site_id);

-- ---------- DHCP options ----------
CREATE TABLE synecc.dhcp_option (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id   uuid NOT NULL REFERENCES synecc.customer(id) ON DELETE CASCADE,
  source        text NOT NULL,
  import_run_id uuid REFERENCES synecc.import_run(id) ON DELETE SET NULL,
  level         text NOT NULL CHECK (level IN ('server', 'network', 'range', 'fixed', 'class')),
  network       cidr,                -- level network: the network the option is set on
  ip            inet,                -- level range: first address; level fixed: the fixed address
  target        text,                -- readable target: server name, range, class name
  server        text,
  vendor_class  text,
  user_class    text,
  code          integer NOT NULL CHECK (code BETWEEN 0 AND 255),
  name          text,
  value         text NOT NULL CHECK (length(value) <= 4000),
  subnet_id     uuid,
  site_id       uuid REFERENCES synecc.site(id) ON DELETE SET NULL
);
CREATE INDEX dhcp_option_customer_idx ON synecc.dhcp_option (customer_id, source);
CREATE INDEX dhcp_option_subnet_idx ON synecc.dhcp_option (subnet_id);

-- ---------- DHCP leases ----------
CREATE TABLE synecc.dhcp_lease (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id   uuid NOT NULL REFERENCES synecc.customer(id) ON DELETE CASCADE,
  source        text NOT NULL,
  import_run_id uuid REFERENCES synecc.import_run(id) ON DELETE SET NULL,
  ip            inet NOT NULL,
  mac           text CHECK (mac IS NULL OR mac ~ '^([0-9a-f]{2}:){5}[0-9a-f]{2}$'),
  client_id     text,
  hostname      text,
  state         text NOT NULL DEFAULT 'unknown' CHECK (state IN ('active', 'expired', 'free', 'backup', 'declined', 'abandoned', 'reserved', 'unknown')),
  starts        timestamptz,
  ends          timestamptz,
  server        text,
  subnet_id     uuid,
  range_id      uuid,
  site_id       uuid REFERENCES synecc.site(id) ON DELETE SET NULL
);
CREATE INDEX dhcp_lease_customer_idx ON synecc.dhcp_lease (customer_id, source);
CREATE INDEX dhcp_lease_ip_gist ON synecc.dhcp_lease USING gist (ip inet_ops);
CREATE INDEX dhcp_lease_subnet_idx ON synecc.dhcp_lease (subnet_id);
CREATE INDEX dhcp_lease_range_idx ON synecc.dhcp_lease (range_id);
CREATE INDEX dhcp_lease_site_idx ON synecc.dhcp_lease (site_id);
CREATE INDEX dhcp_option_site_idx ON synecc.dhcp_option (site_id);

-- ---------- Row-level security ----------
-- A site is location metadata: visible with any of the modules whose objects it groups. Counts and lists of the
-- objects inside it still pass through their own tables' policies.
ALTER TABLE synecc.site ENABLE ROW LEVEL SECURITY;
CREATE POLICY site_read ON synecc.site FOR SELECT TO synecc_app
  USING (customer_id = ANY ((SELECT synecc.readable_customers('ipam'))::uuid[])
      OR customer_id = ANY ((SELECT synecc.readable_customers('dhcp'))::uuid[])
      OR customer_id = ANY ((SELECT synecc.readable_customers('devices'))::uuid[]));
ALTER TABLE synecc.vlan ENABLE ROW LEVEL SECURITY;
CREATE POLICY vlan_read ON synecc.vlan FOR SELECT TO synecc_app
  USING (customer_id = ANY ((SELECT synecc.readable_customers('ipam'))::uuid[])
      OR customer_id = ANY ((SELECT synecc.readable_customers('devices'))::uuid[]));
ALTER TABLE synecc.dhcp_option ENABLE ROW LEVEL SECURITY;
CREATE POLICY dhcp_option_read ON synecc.dhcp_option FOR SELECT TO synecc_app
  USING (customer_id = ANY ((SELECT synecc.readable_customers('dhcp'))::uuid[]));
ALTER TABLE synecc.dhcp_lease ENABLE ROW LEVEL SECURITY;
CREATE POLICY dhcp_lease_read ON synecc.dhcp_lease FOR SELECT TO synecc_app
  USING (customer_id = ANY ((SELECT synecc.readable_customers('dhcp'))::uuid[]));
GRANT SELECT ON synecc.site, synecc.vlan, synecc.dhcp_option, synecc.dhcp_lease TO synecc_app;

-- ---------- Correlation, run by the import job after every load ----------
CREATE FUNCTION synecc.refresh_sites(p_customer uuid) RETURNS integer
LANGUAGE plpgsql VOLATILE SET search_path = synecc, pg_temp AS $$
DECLARE n integer;
BEGIN
  -- 1. Each subnet's own location levels, from its attributes.
  UPDATE synecc.ipam_subnet SET location = '{}' WHERE customer_id = p_customer AND location <> '{}';
  WITH mp AS (SELECT * FROM synecc.location_map(p_customer)),
  own AS (
    SELECT DISTINCT ON (s.id, mp.level) s.id, mp.level, btrim(e.value) AS val
      FROM synecc.ipam_subnet s
      CROSS JOIN LATERAL jsonb_each_text(s.attributes) e
      JOIN mp ON mp.attr = lower(btrim(e.key))
     WHERE s.customer_id = p_customer AND btrim(e.value) <> ''
     ORDER BY s.id, mp.level, mp.rank),
  agg AS (SELECT id, jsonb_object_agg(level, val) AS loc FROM own GROUP BY id)
  UPDATE synecc.ipam_subnet s SET location = agg.loc FROM agg WHERE s.id = agg.id;

  -- 2. Missing levels are inherited from the closest enclosing subnet (any platform) that has them.
  WITH eff AS (
    SELECT DISTINCT ON (s.id, e.key) s.id, e.key, e.value
      FROM synecc.ipam_subnet s
      JOIN synecc.ipam_subnet p ON p.customer_id = s.customer_id AND p.network >>= s.network AND p.location <> '{}'
      CROSS JOIN LATERAL jsonb_each_text(p.location) e
     WHERE s.customer_id = p_customer
     ORDER BY s.id, e.key, masklen(p.network) DESC, (p.id = s.id) DESC),
  agg AS (SELECT id, jsonb_object_agg(key, value) AS loc FROM eff GROUP BY id)
  UPDATE synecc.ipam_subnet s SET location = agg.loc FROM agg WHERE s.id = agg.id AND s.location IS DISTINCT FROM agg.loc;

  -- 3. Devices: their own site and attributes win; missing levels come from the subnet of the management address.
  UPDATE synecc.device d SET mgmt_subnet_id = m.sid
    FROM (SELECT DISTINCT ON (x.id) x.id AS did, s.id AS sid
            FROM synecc.device x
            JOIN synecc.ipam_subnet s ON s.customer_id = x.customer_id AND s.kind = 'network' AND s.network >>= x.mgmt_ip
           WHERE x.customer_id = p_customer AND x.mgmt_ip IS NOT NULL
           ORDER BY x.id, masklen(s.network) DESC) m
   WHERE d.id = m.did AND d.mgmt_subnet_id IS DISTINCT FROM m.sid;
  UPDATE synecc.device d SET mgmt_subnet_id = NULL
   WHERE d.customer_id = p_customer AND d.mgmt_subnet_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM synecc.ipam_subnet s WHERE s.id = d.mgmt_subnet_id);
  WITH mp AS (SELECT * FROM synecc.location_map(p_customer) UNION ALL SELECT '__site', 'site', -1),
  own AS (
    SELECT DISTINCT ON (d.id, mp.level) d.id, mp.level, btrim(e.value) AS val
      FROM synecc.device d
      CROSS JOIN LATERAL jsonb_each_text(d.attributes || CASE WHEN d.site IS NOT NULL THEN jsonb_build_object('__site', d.site) ELSE '{}'::jsonb END) e
      JOIN mp ON mp.attr = lower(btrim(e.key))
     WHERE d.customer_id = p_customer AND btrim(e.value) <> ''
     ORDER BY d.id, mp.level, mp.rank),
  agg AS (SELECT id, jsonb_object_agg(level, val) AS loc FROM own GROUP BY id)
  -- A device that names another site than its subnet's keeps only what it says (no borrowing of the other site's levels).
  UPDATE synecc.device d SET location = CASE
      WHEN synecc.site_key(agg.loc->>'site') IS NOT NULL AND synecc.site_key(s.location->>'site') IS NOT NULL
       AND synecc.site_key(agg.loc->>'site') <> synecc.site_key(s.location->>'site') THEN agg.loc
      ELSE coalesce(s.location, '{}') || coalesce(agg.loc, '{}') END
    FROM synecc.device d0
    LEFT JOIN agg ON agg.id = d0.id
    LEFT JOIN synecc.ipam_subnet s ON s.id = d0.mgmt_subnet_id
   WHERE d.id = d0.id AND d0.customer_id = p_customer;

  -- 4. Sites: one per folded site name; each level takes the most common value, differences are kept as conflicts.
  WITH obj AS (
    SELECT location, source FROM synecc.ipam_subnet WHERE customer_id = p_customer AND synecc.site_key(location->>'site') IS NOT NULL
    UNION ALL
    SELECT location, source FROM synecc.device WHERE customer_id = p_customer AND synecc.site_key(location->>'site') IS NOT NULL),
  g AS (
    SELECT synecc.site_key(location->>'site') AS key,
           mode() WITHIN GROUP (ORDER BY location->>'site') AS name,
           mode() WITHIN GROUP (ORDER BY location->>'region') AS region,
           mode() WITHIN GROUP (ORDER BY location->>'country') AS country,
           mode() WITHIN GROUP (ORDER BY location->>'state') AS state,
           mode() WITHIN GROUP (ORDER BY location->>'city') AS city,
           mode() WITHIN GROUP (ORDER BY location->>'address') AS address,
           coalesce(array_agg(DISTINCT location->>'building') FILTER (WHERE location ? 'building'), '{}') AS buildings,
           array_agg(DISTINCT source) AS sources,
           jsonb_strip_nulls(jsonb_build_object(
             'region',  CASE WHEN count(DISTINCT upper(location->>'region'))  > 1 THEN to_jsonb(array_agg(DISTINCT location->>'region')  FILTER (WHERE location ? 'region'))  END,
             'country', CASE WHEN count(DISTINCT upper(location->>'country')) > 1 THEN to_jsonb(array_agg(DISTINCT location->>'country') FILTER (WHERE location ? 'country')) END,
             'state',   CASE WHEN count(DISTINCT upper(location->>'state'))   > 1 THEN to_jsonb(array_agg(DISTINCT location->>'state')   FILTER (WHERE location ? 'state'))   END,
             'city',    CASE WHEN count(DISTINCT upper(location->>'city'))    > 1 THEN to_jsonb(array_agg(DISTINCT location->>'city')    FILTER (WHERE location ? 'city'))    END)) AS conflicts
      FROM obj GROUP BY 1)
  INSERT INTO synecc.site AS t (customer_id, key, name, region, country, state, city, address, buildings, sources, conflicts, refreshed_at)
  SELECT p_customer, g.key, g.name, g.region, g.country, g.state, g.city, g.address, g.buildings, g.sources, g.conflicts, now() FROM g
  ON CONFLICT (customer_id, key) DO UPDATE SET name = EXCLUDED.name, region = EXCLUDED.region, country = EXCLUDED.country, state = EXCLUDED.state,
    city = EXCLUDED.city, address = EXCLUDED.address, buildings = EXCLUDED.buildings, sources = EXCLUDED.sources, conflicts = EXCLUDED.conflicts, refreshed_at = now();
  DELETE FROM synecc.site t WHERE t.customer_id = p_customer AND t.refreshed_at < now();   -- sites no object mentions any more
  -- (now() is the transaction start, so rows touched above in this transaction are kept.)

  -- 5. Every object points at its site.
  UPDATE synecc.ipam_subnet s SET site_id = t.id FROM synecc.site t
   WHERE s.customer_id = p_customer AND t.customer_id = p_customer AND t.key = synecc.site_key(s.location->>'site') AND s.site_id IS DISTINCT FROM t.id;
  UPDATE synecc.ipam_subnet s SET site_id = NULL WHERE s.customer_id = p_customer AND s.site_id IS NOT NULL AND synecc.site_key(s.location->>'site') IS NULL;
  UPDATE synecc.device d SET site_id = t.id FROM synecc.site t
   WHERE d.customer_id = p_customer AND t.customer_id = p_customer AND t.key = synecc.site_key(d.location->>'site') AND d.site_id IS DISTINCT FROM t.id;
  UPDATE synecc.device d SET site_id = NULL WHERE d.customer_id = p_customer AND d.site_id IS NOT NULL AND synecc.site_key(d.location->>'site') IS NULL;

  -- Ranges, options and leases sit in their most specific network.
  UPDATE synecc.ddi_range r SET subnet_id = m.sid, site_id = m.site
    FROM (SELECT DISTINCT ON (x.id) x.id AS rid, s.id AS sid, s.site_id AS site
            FROM synecc.ddi_range x
            JOIN synecc.ipam_subnet s ON s.customer_id = x.customer_id AND s.kind = 'network' AND s.network >>= x.start_ip
           WHERE x.customer_id = p_customer
           ORDER BY x.id, masklen(s.network) DESC) m
   WHERE r.id = m.rid AND (r.subnet_id IS DISTINCT FROM m.sid OR r.site_id IS DISTINCT FROM m.site);
  UPDATE synecc.dhcp_option o SET subnet_id = m.sid, site_id = m.site
    FROM (SELECT DISTINCT ON (x.id) x.id AS oid, s.id AS sid, s.site_id AS site
            FROM synecc.dhcp_option x
            JOIN synecc.ipam_subnet s ON s.customer_id = x.customer_id AND s.kind = 'network'
                 AND ((x.network IS NOT NULL AND s.network = x.network) OR (x.network IS NULL AND x.ip IS NOT NULL AND s.network >>= x.ip))
           WHERE x.customer_id = p_customer
           ORDER BY x.id, masklen(s.network) DESC) m
   WHERE o.id = m.oid AND (o.subnet_id IS DISTINCT FROM m.sid OR o.site_id IS DISTINCT FROM m.site);
  UPDATE synecc.dhcp_lease l SET subnet_id = m.sid, site_id = m.site
    FROM (SELECT DISTINCT ON (x.id) x.id AS lid, s.id AS sid, s.site_id AS site
            FROM synecc.dhcp_lease x
            JOIN synecc.ipam_subnet s ON s.customer_id = x.customer_id AND s.kind = 'network' AND s.network >>= x.ip
           WHERE x.customer_id = p_customer
           ORDER BY x.id, masklen(s.network) DESC) m
   WHERE l.id = m.lid AND (l.subnet_id IS DISTINCT FROM m.sid OR l.site_id IS DISTINCT FROM m.site);
  UPDATE synecc.dhcp_lease l SET range_id = m.rid
    FROM (SELECT DISTINCT ON (x.id) x.id AS lid, r.id AS rid
            FROM synecc.dhcp_lease x
            JOIN synecc.ddi_range r ON r.customer_id = x.customer_id AND r.subnet_id = x.subnet_id AND r.kind = 'dhcp'
                 AND family(r.start_ip) = family(x.ip) AND x.ip BETWEEN r.start_ip AND r.end_ip
           WHERE x.customer_id = p_customer AND x.subnet_id IS NOT NULL
           ORDER BY x.id, (r.source = x.source) DESC, r.start_ip DESC) m
   WHERE l.id = m.lid AND l.range_id IS DISTINCT FROM m.rid;

  -- 6. VLANs per site, from subnets and from device interfaces.
  DELETE FROM synecc.vlan WHERE customer_id = p_customer;
  INSERT INTO synecc.vlan (customer_id, site_id, vlan_id, name, subnets, interfaces, devices)
  SELECT p_customer, v.site_id, v.vlan_id,
         (array_agg(v.name ORDER BY v.name) FILTER (WHERE v.name IS NOT NULL))[1],
         count(*) FILTER (WHERE v.kind = 's')::int, count(*) FILTER (WHERE v.kind = 'i')::int, count(DISTINCT v.device_id)::int
    FROM (SELECT s.site_id, btrim(s.vlan) AS vlan_id, coalesce(s.attributes->>'Role', s.name) AS name, 's' AS kind, NULL::uuid AS device_id
            FROM synecc.ipam_subnet s WHERE s.customer_id = p_customer AND s.kind = 'network' AND nullif(btrim(s.vlan), '') IS NOT NULL
          UNION ALL
          SELECT d.site_id, btrim(i.vlan), NULL, 'i', d.id
            FROM synecc.device_interface i JOIN synecc.device d ON d.id = i.device_id
           WHERE i.customer_id = p_customer AND nullif(btrim(i.vlan), '') IS NOT NULL) v
   GROUP BY v.site_id, v.vlan_id;

  SELECT count(*)::int INTO n FROM synecc.site WHERE customer_id = p_customer;
  RETURN n;
END $$;
REVOKE ALL ON FUNCTION synecc.refresh_sites(uuid) FROM PUBLIC;

-- ---------- Checks on sites, DHCP options and leases ----------
CREATE FUNCTION synecc.site_findings(p_customer uuid)
RETURNS TABLE (code text, severity text, module text, object_type text, object_id uuid, subject text, detail text, sources text[])
LANGUAGE sql STABLE SET search_path = synecc, pg_temp AS $$
  SELECT 'SITE_ATTRIBUTE_CONFLICT', 'warning', 'M09.2', 'site', t.id, t.name,
         'Objects of this site disagree on ' || (SELECT string_agg(k || ' (' || (SELECT string_agg(v, ', ') FROM jsonb_array_elements_text(t.conflicts->k) v) || ')', '; ')
                                                   FROM jsonb_object_keys(t.conflicts) k), t.sources
    FROM synecc.site t WHERE t.customer_id = p_customer AND t.conflicts <> '{}'
  UNION ALL
  SELECT 'NETWORK_WITHOUT_SITE', 'info', 'M05.8', 'subnet', s.id, s.network::text,
         coalesce(s.name || ': ', '') || 'no site attribute on the network or on any container above it', ARRAY[s.source]
    FROM synecc.ipam_subnet s WHERE s.customer_id = p_customer AND s.kind = 'network' AND s.site_id IS NULL
  UNION ALL
  SELECT 'DEVICE_SITE_MISMATCH', 'warning', 'M09.2', 'device', d.id, d.hostname,
         'Device says site ' || coalesce(d.site, d.location->>'site') || ', but its management address ' || host(d.mgmt_ip) || ' is in ' || s.network::text || ' of ' || (s.location->>'site'), ARRAY[d.source, s.source]
    FROM synecc.device d JOIN synecc.ipam_subnet s ON s.id = d.mgmt_subnet_id
   WHERE d.customer_id = p_customer AND d.site IS NOT NULL AND synecc.site_key(s.location->>'site') IS NOT NULL
     AND synecc.site_key(d.site) <> synecc.site_key(s.location->>'site')
  UNION ALL
  SELECT 'DHCP_ROUTER_OUTSIDE_SUBNET', 'warning', 'M06.3', 'option', o.id, coalesce(o.target, s.network::text),
         'Option 3 (routers) gives ' || o.value || ', which is not inside ' || s.network::text, ARRAY[o.source]
    FROM synecc.dhcp_option o JOIN synecc.ipam_subnet s ON s.id = o.subnet_id
   WHERE o.customer_id = p_customer AND o.code = 3
     AND EXISTS (SELECT 1 FROM regexp_split_to_table(o.value, '[,; ]+') g
                  WHERE g ~ '^[0-9]{1,3}(\.[0-9]{1,3}){3}$' AND NOT (g::inet << s.network))
  UNION ALL
  SELECT 'DHCP_LEASE_CONFLICT', 'critical', 'M06.5', 'lease', l.id, host(l.ip),
         'Active lease for ' || coalesce(l.mac, 'unknown MAC') || ' on an address fixed or reserved for ' || a.mac || coalesce(' (' || a.hostname || ')', ''), ARRAY[l.source, a.source]
    FROM synecc.dhcp_lease l
    JOIN LATERAL (SELECT x.mac, x.hostname, x.source FROM synecc.ipam_address x
                   WHERE x.customer_id = l.customer_id AND x.ip = l.ip AND x.kind IN ('fixed', 'reservation') AND x.mac IS NOT NULL
                   ORDER BY x.source LIMIT 1) a ON true
   WHERE l.customer_id = p_customer AND l.state = 'active' AND l.mac IS NOT NULL AND l.mac <> a.mac
$$;
REVOKE ALL ON FUNCTION synecc.site_findings(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION synecc.site_findings(uuid) TO synecc_app;

ALTER TABLE synecc.finding DROP CONSTRAINT finding_object_type_check;
ALTER TABLE synecc.finding ADD CONSTRAINT finding_object_type_check
  CHECK (object_type IN ('subnet', 'address', 'range', 'record', 'zone', 'device', 'site', 'option', 'lease'));

CREATE OR REPLACE FUNCTION synecc.refresh_findings(p_customer uuid) RETURNS integer
LANGUAGE sql VOLATILE SET search_path = synecc, pg_temp AS $$
  WITH del AS (DELETE FROM synecc.finding WHERE customer_id = p_customer RETURNING 1),
  ins AS (
    INSERT INTO synecc.finding (customer_id, code, severity, catalog_ref, grant_module, object_type, object_id, subject, detail, sources)
    SELECT p_customer, h.code, h.severity, h.module,
           CASE h.object_type WHEN 'range' THEN 'dhcp'::synecc.module WHEN 'option' THEN 'dhcp'::synecc.module WHEN 'lease' THEN 'dhcp'::synecc.module
                              WHEN 'record' THEN 'dns'::synecc.module WHEN 'zone' THEN 'dns'::synecc.module
                              WHEN 'device' THEN 'devices'::synecc.module ELSE 'ipam'::synecc.module END,
           h.object_type, h.object_id, h.subject, h.detail, h.sources
      FROM (SELECT * FROM synecc.hygiene_findings(p_customer)
            UNION ALL SELECT * FROM synecc.device_findings(p_customer)
            UNION ALL SELECT * FROM synecc.site_findings(p_customer)) h
    RETURNING 1)
  SELECT (SELECT count(*) FROM ins)::int + 0 * (SELECT count(*) FROM del)::int
$$;

-- ---------- Sign-in and sign-out in the audit trail (M16.2) ----------
ALTER TABLE synecc.audit_event DROP CONSTRAINT audit_event_action_check;
ALTER TABLE synecc.audit_event ADD CONSTRAINT audit_event_action_check CHECK (action IN ('insert', 'update', 'delete', 'sign_in', 'sign_out'));

-- Records one sign-in per identity-provider session (the token's sid claim), the first time the API sees it,
-- and a sign-out when the person signs out from SyNECC. The person is always the caller; nothing else is accepted.
CREATE FUNCTION synecc.audit_session(p_action text, p_session text, p_detail jsonb DEFAULT '{}') RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = synecc, pg_temp AS $$
DECLARE me uuid := synecc.current_person();
BEGIN
  IF me IS NULL OR p_action NOT IN ('sign_in', 'sign_out') OR p_session IS NULL OR p_session !~ '^[A-Za-z0-9._:-]{8,128}$' THEN RETURN false; END IF;
  IF EXISTS (SELECT 1 FROM synecc.audit_event WHERE entity = 'session' AND entity_id = p_session AND action = p_action AND actor_id = me) THEN RETURN false; END IF;
  INSERT INTO synecc.audit_event (actor_id, action, entity, entity_id, before, after)
  VALUES (me, p_action, 'session', p_session, NULL,
          jsonb_build_object('person', (SELECT jsonb_build_object('id', p.id, 'email', p.email, 'name', p.display_name) FROM synecc.person p WHERE p.id = me))
          || jsonb_strip_nulls(jsonb_build_object('client', left(p_detail->>'client', 200))));
  RETURN true;
END $$;
REVOKE ALL ON FUNCTION synecc.audit_session(text, text, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION synecc.audit_session(text, text, jsonb) TO synecc_app;
