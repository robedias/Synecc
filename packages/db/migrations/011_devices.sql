-- SyNECC 011: network device inventory (catalogue M09.1, M09.3, M19.5) with interfaces, and device checks.
-- Devices come from discovery (M08), a CMDB (M04.6) or monitoring (M17); v1 reads them, never configures them.

ALTER TABLE synecc.import_run DROP CONSTRAINT import_run_platform_check;
ALTER TABLE synecc.import_run ADD CONSTRAINT import_run_platform_check
  CHECK (platform IN ('infoblox-nios', 'infoblox-uddi', 'microsoft-ipam', 'discovery', 'cmdb', 'monitoring'));

CREATE TABLE synecc.device (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id     uuid NOT NULL REFERENCES synecc.customer(id) ON DELETE CASCADE,
  source          text NOT NULL,
  hostname        text NOT NULL,
  mgmt_ip         inet,
  role            text NOT NULL DEFAULT 'other' CHECK (role IN ('router', 'switch', 'firewall', 'wlc', 'access-point', 'load-balancer', 'ddi-appliance', 'server', 'other')),
  vendor          text,
  model           text,
  os              text,
  os_version      text,
  serial          text,
  site            text,
  status          text NOT NULL DEFAULT 'unknown' CHECK (status IN ('up', 'down', 'unknown')),
  last_seen       timestamptz,
  end_of_life     date,          -- vendor end of support for this model
  licence_expiry  date,          -- earliest licence or support contract expiry
  attributes      jsonb NOT NULL DEFAULT '{}',
  import_run_id   uuid REFERENCES synecc.import_run(id) ON DELETE SET NULL
);
CREATE INDEX device_customer_idx ON synecc.device (customer_id, source);
CREATE INDEX device_mgmt_ip_gist ON synecc.device USING gist (mgmt_ip inet_ops) WHERE mgmt_ip IS NOT NULL;

CREATE TABLE synecc.device_interface (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id   uuid NOT NULL REFERENCES synecc.customer(id) ON DELETE CASCADE,
  device_id     uuid NOT NULL REFERENCES synecc.device(id) ON DELETE CASCADE,
  name          text NOT NULL,
  ip            inet,
  mac           text CHECK (mac IS NULL OR mac ~ '^([0-9a-f]{2}:){5}[0-9a-f]{2}$'),
  vlan          text,
  status        text NOT NULL DEFAULT 'unknown' CHECK (status IN ('up', 'down', 'admin-down', 'unknown')),
  description   text
);
CREATE INDEX device_interface_device_idx ON synecc.device_interface (device_id);
CREATE INDEX device_interface_ip_gist ON synecc.device_interface USING gist (ip inet_ops) WHERE ip IS NOT NULL;

ALTER TABLE synecc.device ENABLE ROW LEVEL SECURITY;
CREATE POLICY device_read ON synecc.device FOR SELECT TO synecc_app
  USING (customer_id = ANY ((SELECT synecc.readable_customers('devices'))::uuid[]));
ALTER TABLE synecc.device_interface ENABLE ROW LEVEL SECURITY;
CREATE POLICY device_interface_read ON synecc.device_interface FOR SELECT TO synecc_app
  USING (customer_id = ANY ((SELECT synecc.readable_customers('devices'))::uuid[]));
GRANT SELECT ON synecc.device, synecc.device_interface TO synecc_app;

-- Findings may now point at devices.
ALTER TABLE synecc.finding DROP CONSTRAINT finding_object_type_check;
ALTER TABLE synecc.finding ADD CONSTRAINT finding_object_type_check CHECK (object_type IN ('subnet', 'address', 'range', 'record', 'zone', 'device'));
DROP POLICY finding_read ON synecc.finding;
CREATE POLICY finding_read ON synecc.finding FOR SELECT TO synecc_app
  USING ((grant_module = 'ipam' AND customer_id = ANY ((SELECT synecc.readable_customers('ipam'))::uuid[]))
      OR (grant_module = 'dhcp' AND customer_id = ANY ((SELECT synecc.readable_customers('dhcp'))::uuid[]))
      OR (grant_module = 'dns' AND customer_id = ANY ((SELECT synecc.readable_customers('dns'))::uuid[]))
      OR (grant_module = 'devices' AND customer_id = ANY ((SELECT synecc.readable_customers('devices'))::uuid[])));

-- Device checks (M09.3 lifecycle, M19.5 licences, M08.3 correlation with DDI).
CREATE FUNCTION synecc.device_findings(p_customer uuid)
RETURNS TABLE (code text, severity text, module text, object_type text, object_id uuid, subject text, detail text, sources text[])
LANGUAGE sql STABLE SET search_path = synecc, pg_temp AS $$
  SELECT 'DEVICE_END_OF_LIFE', 'warning', 'M09.3', 'device', d.id, d.hostname,
         coalesce(d.vendor || ' ', '') || coalesce(d.model, 'model') || ' reached end of support on ' || d.end_of_life, ARRAY[d.source]
    FROM synecc.device d WHERE d.customer_id = p_customer AND d.end_of_life < current_date
  UNION ALL
  SELECT CASE WHEN d.licence_expiry < current_date THEN 'LICENCE_EXPIRED' ELSE 'LICENCE_EXPIRING' END,
         CASE WHEN d.licence_expiry < current_date THEN 'critical' ELSE 'warning' END, 'M19.5', 'device', d.id, d.hostname,
         CASE WHEN d.licence_expiry < current_date THEN 'Licence or support expired on ' ELSE 'Licence or support expires on ' END || d.licence_expiry, ARRAY[d.source]
    FROM synecc.device d WHERE d.customer_id = p_customer AND d.licence_expiry < current_date + 60
  UNION ALL
  SELECT 'DEVICE_DOWN', 'critical', 'M09.1', 'device', d.id, d.hostname, 'Not responding since ' || coalesce(to_char(d.last_seen, 'YYYY-MM-DD HH24:MI'), 'unknown'), ARRAY[d.source]
    FROM synecc.device d WHERE d.customer_id = p_customer AND d.status = 'down'
  UNION ALL
  SELECT 'DEVICE_NOT_IN_DNS', 'info', 'M08.3', 'device', d.id, d.hostname, 'Management address ' || host(d.mgmt_ip) || ' has no A record', ARRAY[d.source]
    FROM synecc.device d
   WHERE d.customer_id = p_customer AND d.mgmt_ip IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM synecc.dns_record r WHERE r.customer_id = d.customer_id AND r.type IN ('A', 'AAAA') AND r.ip = d.mgmt_ip)
  UNION ALL
  SELECT 'DEVICE_NOT_IN_IPAM', 'info', 'M08.3', 'device', d.id, d.hostname, 'Management address ' || host(d.mgmt_ip) || ' is not recorded in IPAM', ARRAY[d.source]
    FROM synecc.device d
   WHERE d.customer_id = p_customer AND d.mgmt_ip IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM synecc.ipam_address a WHERE a.customer_id = d.customer_id AND a.ip = d.mgmt_ip)
$$;

CREATE OR REPLACE FUNCTION synecc.refresh_findings(p_customer uuid) RETURNS integer
LANGUAGE sql VOLATILE SET search_path = synecc, pg_temp AS $$
  WITH del AS (DELETE FROM synecc.finding WHERE customer_id = p_customer RETURNING 1),
  ins AS (
    INSERT INTO synecc.finding (customer_id, code, severity, catalog_ref, grant_module, object_type, object_id, subject, detail, sources)
    SELECT p_customer, h.code, h.severity, h.module,
           CASE h.object_type WHEN 'range' THEN 'dhcp'::synecc.module WHEN 'record' THEN 'dns'::synecc.module WHEN 'zone' THEN 'dns'::synecc.module
                              WHEN 'device' THEN 'devices'::synecc.module ELSE 'ipam'::synecc.module END,
           h.object_type, h.object_id, h.subject, h.detail, h.sources
      FROM (SELECT * FROM synecc.hygiene_findings(p_customer) UNION ALL SELECT * FROM synecc.device_findings(p_customer)) h
    RETURNING 1)
  SELECT (SELECT count(*) FROM ins)::int + 0 * (SELECT count(*) FROM del)::int
$$;
REVOKE ALL ON FUNCTION synecc.device_findings(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION synecc.device_findings(uuid) TO synecc_app;
