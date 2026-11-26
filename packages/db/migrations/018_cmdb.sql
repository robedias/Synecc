-- SyNECC 018: CMDB connector (catalogue M04.6, read-only): configuration items with an IP address from a CMDB CSV
-- export (drop folder) or the ServiceNow Table API, correlated with subnets, IPAM and DNS (M05.7, Roberto's request).
ALTER TABLE synecc.connector DROP CONSTRAINT connector_kind_check;
ALTER TABLE synecc.connector ADD CONSTRAINT connector_kind_check
  CHECK (kind IN ('infoblox-wapi', 'infoblox-uddi', 'microsoft-collector', 'cmdb-csv', 'servicenow-cmdb'));

CREATE TABLE synecc.cmdb_item (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id       uuid NOT NULL REFERENCES synecc.customer(id) ON DELETE CASCADE,
  source            text NOT NULL,
  import_run_id     uuid REFERENCES synecc.import_run(id) ON DELETE SET NULL,
  ci_key            text NOT NULL,          -- sys_id in ServiceNow, the id column of a CSV export
  name              text NOT NULL,
  ci_class          text,
  ip                inet,
  mac               text CHECK (mac IS NULL OR mac ~ '^([0-9a-f]{2}:){5}[0-9a-f]{2}$'),
  fqdn              text,
  site              text,
  owner             text,
  environment       text,
  os                text,
  status            text,
  attributes        jsonb NOT NULL DEFAULT '{}',
  subnet_id         uuid,
  source_key        text,
  content_hash      text,
  first_seen_at     timestamptz NOT NULL DEFAULT now(),
  last_seen_at      timestamptz NOT NULL DEFAULT now(),
  changed_at        timestamptz NOT NULL DEFAULT now(),
  source_created_at timestamptz,
  source_updated_at timestamptz,
  disabled          boolean NOT NULL DEFAULT false,
  connector_id      uuid,
  UNIQUE (customer_id, source, ci_key)
);
CREATE INDEX cmdb_item_ip_gist ON synecc.cmdb_item USING gist (ip inet_ops) WHERE ip IS NOT NULL;
CREATE INDEX cmdb_item_subnet_idx ON synecc.cmdb_item (subnet_id);
-- CMDB items are endpoints of networks: visible with IPAM or Devices access.
ALTER TABLE synecc.cmdb_item ENABLE ROW LEVEL SECURITY;
CREATE POLICY cmdb_item_read ON synecc.cmdb_item FOR SELECT TO synecc_app
  USING (customer_id = ANY ((SELECT synecc.readable_customers('ipam'))::uuid[]) OR customer_id = ANY ((SELECT synecc.readable_customers('devices'))::uuid[]));
GRANT SELECT ON synecc.cmdb_item TO synecc_app;

ALTER TABLE synecc.object_change DROP CONSTRAINT object_change_object_type_check;
ALTER TABLE synecc.object_change ADD CONSTRAINT object_change_object_type_check CHECK (object_type IN ('subnet', 'range', 'address', 'zone', 'record', 'device', 'cmdb'));
ALTER TABLE synecc.finding DROP CONSTRAINT finding_object_type_check;
ALTER TABLE synecc.finding ADD CONSTRAINT finding_object_type_check
  CHECK (object_type IN ('subnet', 'address', 'range', 'record', 'zone', 'device', 'site', 'option', 'lease', 'server', 'cmdb'));

-- Each CI points at its most specific network (computed with the other links after every load).
CREATE OR REPLACE FUNCTION synecc.refresh_cmdb_links(p_customer uuid) RETURNS integer
LANGUAGE plpgsql VOLATILE SET search_path = synecc, pg_temp AS $$
DECLARE n integer;
BEGIN
  UPDATE synecc.cmdb_item c SET subnet_id = m.sid
    FROM (SELECT DISTINCT ON (x.id) x.id AS cid, s.id AS sid
            FROM synecc.cmdb_item x JOIN synecc.ipam_subnet s ON s.customer_id = x.customer_id AND s.kind = 'network' AND s.network >>= x.ip
           WHERE x.customer_id = p_customer AND x.ip IS NOT NULL ORDER BY x.id, masklen(s.network) DESC) m
   WHERE c.id = m.cid AND c.subnet_id IS DISTINCT FROM m.sid;
  UPDATE synecc.cmdb_item c SET subnet_id = NULL WHERE c.customer_id = p_customer AND c.subnet_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM synecc.ipam_subnet s WHERE s.id = c.subnet_id);
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END $$;
REVOKE ALL ON FUNCTION synecc.refresh_cmdb_links(uuid) FROM PUBLIC;

-- CMDB checks: a CI whose address is in no known network, a CI whose name disagrees with DNS for its address,
-- and a CI address that IPAM does not record.
CREATE FUNCTION synecc.cmdb_findings(p_customer uuid)
RETURNS TABLE (code text, severity text, module text, object_type text, object_id uuid, subject text, detail text, sources text[])
LANGUAGE sql STABLE SET search_path = synecc, pg_temp AS $$
  SELECT 'CMDB_OUTSIDE_SUBNETS', 'warning', 'M04.6', 'cmdb', c.id, c.name, 'CMDB address ' || host(c.ip) || ' is in no known network', ARRAY[c.source]
    FROM synecc.cmdb_item c WHERE c.customer_id = p_customer AND c.ip IS NOT NULL AND c.subnet_id IS NULL
  UNION ALL
  SELECT 'CMDB_NAME_MISMATCH', 'info', 'M04.6', 'cmdb', c.id, c.name,
         'CMDB names ' || host(c.ip) || ' ' || c.name || ', DNS names it ' || string_agg(DISTINCT d.name, ', '), ARRAY[c.source]
    FROM synecc.cmdb_item c JOIN synecc.dns_record d ON d.customer_id = c.customer_id AND d.type IN ('A', 'AAAA') AND d.ip = c.ip
   WHERE c.customer_id = p_customer
   GROUP BY c.id, c.name, c.ip, c.fqdn, c.source
  HAVING NOT bool_or(split_part(d.name, '.', 1) = lower(split_part(c.name, '.', 1)) OR d.name = lower(coalesce(c.fqdn, '')))
  UNION ALL
  SELECT 'CMDB_NOT_IN_IPAM', 'info', 'M04.6', 'cmdb', c.id, c.name, 'CMDB address ' || host(c.ip) || ' has no IPAM record or reservation', ARRAY[c.source]
    FROM synecc.cmdb_item c
   WHERE c.customer_id = p_customer AND c.ip IS NOT NULL AND c.subnet_id IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM synecc.ipam_address a WHERE a.customer_id = c.customer_id AND a.ip = c.ip)
$$;
REVOKE ALL ON FUNCTION synecc.cmdb_findings(uuid) FROM PUBLIC;

-- Findings now include the CMDB checks (CMDB items are IPAM objects for grants).
CREATE OR REPLACE FUNCTION synecc.refresh_findings(p_customer uuid) RETURNS integer
LANGUAGE plpgsql VOLATILE SET search_path = synecc, pg_temp AS $$
DECLARE n integer;
BEGIN
  CREATE TEMP TABLE IF NOT EXISTS _finding_now (dedup_key text, code text, severity text, catalog_ref text, grant_module synecc.module,
    object_type text, object_id uuid, subject text, detail text, sources text[]) ON COMMIT DROP;
  DELETE FROM _finding_now;
  INSERT INTO _finding_now
  SELECT DISTINCT ON (k) k, h.code, h.severity, h.module,
         CASE h.object_type WHEN 'range' THEN 'dhcp'::synecc.module WHEN 'option' THEN 'dhcp'::synecc.module WHEN 'lease' THEN 'dhcp'::synecc.module
                            WHEN 'server' THEN 'dhcp'::synecc.module WHEN 'record' THEN 'dns'::synecc.module WHEN 'zone' THEN 'dns'::synecc.module
                            WHEN 'device' THEN 'devices'::synecc.module ELSE 'ipam'::synecc.module END,
         h.object_type, h.object_id, h.subject, h.detail, h.sources
    FROM (SELECT x.*, x.code || '|' || x.object_type || '|' || x.subject
                      || CASE WHEN x.object_type IN ('lease', 'option') THEN '' ELSE '|' || coalesce(x.object_id::text, '') END AS k
            FROM (SELECT * FROM synecc.hygiene_findings(p_customer)
                  UNION ALL SELECT * FROM synecc.device_findings(p_customer)
                  UNION ALL SELECT * FROM synecc.site_findings(p_customer)
                  UNION ALL SELECT * FROM synecc.ddi_findings(p_customer)
                  UNION ALL SELECT * FROM synecc.cmdb_findings(p_customer)) x) h
   ORDER BY k, CASE h.severity WHEN 'critical' THEN 1 WHEN 'warning' THEN 2 ELSE 3 END;

  UPDATE synecc.finding f SET severity = n2.severity, catalog_ref = n2.catalog_ref, grant_module = n2.grant_module, object_id = n2.object_id,
         detail = n2.detail, sources = n2.sources, last_seen_at = now()
    FROM _finding_now n2 WHERE f.customer_id = p_customer AND f.dedup_key = n2.dedup_key;
  INSERT INTO synecc.finding (customer_id, dedup_key, code, severity, catalog_ref, grant_module, object_type, object_id, subject, detail, sources)
  SELECT p_customer, n2.dedup_key, n2.code, n2.severity, n2.catalog_ref, n2.grant_module, n2.object_type, n2.object_id, n2.subject, n2.detail, n2.sources
    FROM _finding_now n2
   WHERE NOT EXISTS (SELECT 1 FROM synecc.finding f WHERE f.customer_id = p_customer AND f.dedup_key = n2.dedup_key);
  WITH gone AS (
    DELETE FROM synecc.finding f WHERE f.customer_id = p_customer AND NOT EXISTS (SELECT 1 FROM _finding_now n2 WHERE n2.dedup_key = f.dedup_key)
    RETURNING f.*)
  INSERT INTO synecc.finding_history (customer_id, dedup_key, code, severity, catalog_ref, grant_module, object_type, object_id, subject, detail, status, comment, first_seen_at)
  SELECT customer_id, dedup_key, code, severity, catalog_ref, grant_module, object_type, object_id, subject, detail, status, comment, first_seen_at FROM gone;

  -- Accepted risks: active suppressions mark matching findings; expired ones reopen them.
  UPDATE synecc.finding f SET status = 'accepted_risk', suppression_id = s.id, comment = coalesce(f.comment, s.reason)
    FROM synecc.finding_suppression s
   WHERE f.customer_id = p_customer AND s.customer_id = p_customer AND s.expires_at > now() AND s.code = f.code
     AND (s.subject_pattern IS NULL OR f.subject LIKE s.subject_pattern)
     AND NOT EXISTS (SELECT 1 FROM synecc.finding_suppression s2 WHERE s2.id = f.suppression_id AND s2.expires_at > now());
  UPDATE synecc.finding f SET status = 'open', suppression_id = NULL
   WHERE f.customer_id = p_customer AND f.status = 'accepted_risk'
     AND NOT EXISTS (SELECT 1 FROM synecc.finding_suppression s WHERE s.id = f.suppression_id AND s.expires_at > now());

  SELECT count(*)::int INTO n FROM synecc.finding WHERE customer_id = p_customer;
  RETURN n;
END $$;

