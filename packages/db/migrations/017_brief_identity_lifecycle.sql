-- SyNECC 017: research implementation brief (P0 and P1).
--  * Stable identity: imports upsert on natural keys instead of delete-and-reload, so ids survive every run; each row
--    keeps first/last seen, a content hash and the platform's own key and timestamps. Rows that disappear are removed
--    only after a complete run with under 2% failed rows, and every creation, change and removal is logged in
--    object_change (the history the brief asks deleted_at for, without hiding rows in every query).
--  * Import runs: connector, mode (full / incremental), watermark, API version, outcome counts, 'partial' status, and
--    import_error with the raw payload of each failed row.
--  * Findings lifecycle: one row per dedup key with open / acknowledged / accepted_risk, first and last seen;
--    resolved findings move to finding_history; finding_suppression accepts a risk until an expiry date.
--  * Utilisation thresholds per customer (default warning 80%, critical 95%) on subnets and DHCP ranges.
--  * DNS depth (zone SOA, servers, dynamic update, AD integration, aging; record TTL, aging, dynamic, SRV/MX fields),
--    ddi_server with DHCP failover, ip_space with a canonical space across sources, utilisation_snapshot history.

-- ---------- Import runs and errors ----------
ALTER TABLE synecc.import_run DROP CONSTRAINT import_run_status_check;
ALTER TABLE synecc.import_run ADD CONSTRAINT import_run_status_check CHECK (status IN ('running', 'succeeded', 'partial', 'failed'));
ALTER TABLE synecc.import_run
  ADD COLUMN connector_id uuid REFERENCES synecc.connector(id) ON DELETE SET NULL,
  ADD COLUMN mode text NOT NULL DEFAULT 'full' CHECK (mode IN ('full', 'incremental')),
  ADD COLUMN watermark timestamptz,
  ADD COLUMN api_version text,
  ADD COLUMN counts jsonb NOT NULL DEFAULT '{}',
  ADD COLUMN message text;
CREATE INDEX import_run_connector_idx ON synecc.import_run (connector_id, started_at DESC);

CREATE TABLE synecc.import_error (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  import_run_id uuid NOT NULL REFERENCES synecc.import_run(id) ON DELETE CASCADE,
  customer_id   uuid NOT NULL REFERENCES synecc.customer(id) ON DELETE CASCADE,
  object_type   text NOT NULL,
  ref           text,
  code          text NOT NULL,
  message       text NOT NULL,
  raw           jsonb,
  at            timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX import_error_run_idx ON synecc.import_error (import_run_id);
-- Raw payloads can hold any module's data: platform administrators only.
ALTER TABLE synecc.import_error ENABLE ROW LEVEL SECURITY;
CREATE POLICY import_error_read ON synecc.import_error FOR SELECT TO synecc_app USING ((SELECT synecc.is_platform_admin()));
GRANT SELECT ON synecc.import_error TO synecc_app;

-- ---------- Stable identity on the inventory tables ----------
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['ipam_subnet', 'ddi_range', 'ipam_address', 'dns_zone', 'dns_record', 'device'] LOOP
    EXECUTE format('ALTER TABLE synecc.%I
      ADD COLUMN source_key text,
      ADD COLUMN content_hash text,
      ADD COLUMN first_seen_at timestamptz NOT NULL DEFAULT now(),
      ADD COLUMN last_seen_at timestamptz NOT NULL DEFAULT now(),
      ADD COLUMN changed_at timestamptz NOT NULL DEFAULT now(),
      ADD COLUMN source_created_at timestamptz,
      ADD COLUMN source_updated_at timestamptz,
      ADD COLUMN disabled boolean NOT NULL DEFAULT false,
      ADD COLUMN connector_id uuid', t);
  END LOOP;
END $$;
ALTER TABLE synecc.ddi_range ADD COLUMN attributes jsonb NOT NULL DEFAULT '{}', ADD COLUMN used_addresses integer;
ALTER TABLE synecc.ipam_address ADD COLUMN attributes jsonb NOT NULL DEFAULT '{}';
ALTER TABLE synecc.dns_zone ADD COLUMN attributes jsonb NOT NULL DEFAULT '{}',
  ADD COLUMN soa_serial bigint, ADD COLUMN primary_servers text[] NOT NULL DEFAULT '{}', ADD COLUMN secondary_servers text[] NOT NULL DEFAULT '{}',
  ADD COLUMN dynamic_update text, ADD COLUMN ad_integrated boolean, ADD COLUMN aging_enabled boolean,
  ADD COLUMN no_refresh_hours integer, ADD COLUMN refresh_hours integer;
ALTER TABLE synecc.dns_record ADD COLUMN ttl_s integer, ADD COLUMN aging_timestamp timestamptz, ADD COLUMN dynamic boolean NOT NULL DEFAULT false,
  ADD COLUMN priority integer, ADD COLUMN weight integer, ADD COLUMN port integer, ADD COLUMN zone_id uuid, ADD COLUMN last_queried_at timestamptz;
ALTER TABLE synecc.dns_zone DROP CONSTRAINT dns_zone_kind_check;
ALTER TABLE synecc.dns_zone ADD CONSTRAINT dns_zone_kind_check CHECK (kind IN ('authoritative', 'forward', 'delegated', 'reverse', 'conditional-forwarder', 'stub', 'secondary'));

-- Natural keys. Rows that would collide (only possible from older delete-and-reload imports) keep the oldest.
DELETE FROM synecc.ddi_range a USING synecc.ddi_range b WHERE a.customer_id = b.customer_id AND a.source = b.source AND a.view = b.view
  AND a.kind = b.kind AND a.start_ip = b.start_ip AND a.end_ip = b.end_ip AND a.id > b.id;
DELETE FROM synecc.ipam_address a USING synecc.ipam_address b WHERE a.customer_id = b.customer_id AND a.source = b.source AND a.view = b.view
  AND a.ip = b.ip AND a.kind = b.kind AND a.id > b.id;
DELETE FROM synecc.dns_zone a USING synecc.dns_zone b WHERE a.customer_id = b.customer_id AND a.source = b.source AND a.view = b.view
  AND a.fqdn = b.fqdn AND a.kind = b.kind AND a.id > b.id;
DELETE FROM synecc.dns_record a USING synecc.dns_record b WHERE a.customer_id = b.customer_id AND a.source = b.source AND a.view = b.view
  AND a.name = b.name AND a.type = b.type AND md5(a.value) = md5(b.value) AND a.id > b.id;
DELETE FROM synecc.device a USING synecc.device b WHERE a.customer_id = b.customer_id AND a.source = b.source AND a.hostname = b.hostname AND a.id > b.id;
CREATE UNIQUE INDEX ddi_range_natural ON synecc.ddi_range (customer_id, source, view, kind, start_ip, end_ip);
CREATE UNIQUE INDEX ipam_address_natural ON synecc.ipam_address (customer_id, source, view, ip, kind);
CREATE UNIQUE INDEX dns_zone_natural ON synecc.dns_zone (customer_id, source, view, fqdn, kind);
CREATE UNIQUE INDEX dns_record_natural ON synecc.dns_record (customer_id, source, view, name, type, md5(value));
CREATE UNIQUE INDEX device_natural ON synecc.device (customer_id, source, hostname);

-- ---------- Change log ----------
CREATE TABLE synecc.object_change (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  customer_id   uuid NOT NULL REFERENCES synecc.customer(id) ON DELETE CASCADE,
  import_run_id uuid REFERENCES synecc.import_run(id) ON DELETE SET NULL,
  source        text NOT NULL,
  object_type   text NOT NULL CHECK (object_type IN ('subnet', 'range', 'address', 'zone', 'record', 'device')),
  object_id     uuid NOT NULL,
  natural_key   text NOT NULL,
  change        text NOT NULL CHECK (change IN ('created', 'updated', 'deleted')),
  grant_module  synecc.module NOT NULL,
  at            timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX object_change_customer_idx ON synecc.object_change (customer_id, at DESC);
CREATE INDEX object_change_object_idx ON synecc.object_change (object_id);
ALTER TABLE synecc.object_change ENABLE ROW LEVEL SECURITY;
CREATE POLICY object_change_read ON synecc.object_change FOR SELECT TO synecc_app
  USING ((grant_module = 'ipam' AND customer_id = ANY ((SELECT synecc.readable_customers('ipam'))::uuid[]))
      OR (grant_module = 'dhcp' AND customer_id = ANY ((SELECT synecc.readable_customers('dhcp'))::uuid[]))
      OR (grant_module = 'dns' AND customer_id = ANY ((SELECT synecc.readable_customers('dns'))::uuid[]))
      OR (grant_module = 'devices' AND customer_id = ANY ((SELECT synecc.readable_customers('devices'))::uuid[])));
GRANT SELECT ON synecc.object_change TO synecc_app;

-- ---------- Utilisation thresholds and history ----------
ALTER TABLE synecc.customer
  ADD COLUMN util_warn smallint NOT NULL DEFAULT 80 CHECK (util_warn BETWEEN 1 AND 100),
  ADD COLUMN util_crit smallint NOT NULL DEFAULT 95 CHECK (util_crit BETWEEN 1 AND 100);
ALTER TABLE synecc.customer ADD CONSTRAINT customer_util_order CHECK (util_warn < util_crit);

CREATE TABLE synecc.utilisation_snapshot (
  customer_id uuid NOT NULL REFERENCES synecc.customer(id) ON DELETE CASCADE,
  day         date NOT NULL,
  object_type text NOT NULL CHECK (object_type IN ('subnet', 'range', 'site', 'customer')),
  object_id   uuid NOT NULL,
  label       text,
  used        bigint NOT NULL,
  size        bigint NOT NULL,
  PRIMARY KEY (customer_id, day, object_type, object_id)
);
ALTER TABLE synecc.utilisation_snapshot ENABLE ROW LEVEL SECURITY;
CREATE POLICY utilisation_snapshot_read ON synecc.utilisation_snapshot FOR SELECT TO synecc_app
  USING ((object_type = 'range' AND customer_id = ANY ((SELECT synecc.readable_customers('dhcp'))::uuid[]))
      OR (object_type <> 'range' AND customer_id = ANY ((SELECT synecc.readable_customers('ipam'))::uuid[])));
GRANT SELECT ON synecc.utilisation_snapshot TO synecc_app;

-- One row per subnet, DHCP range, site and the whole customer per day (the last refresh of the day wins).
CREATE FUNCTION synecc.snapshot_utilisation(p_customer uuid) RETURNS integer
LANGUAGE plpgsql VOLATILE SET search_path = synecc, pg_temp AS $$
DECLARE n integer;
BEGIN
  INSERT INTO synecc.utilisation_snapshot (customer_id, day, object_type, object_id, label, used, size)
  SELECT p_customer, current_date, 'subnet', s.id, s.network::text, s.used_addresses, (2 ^ (32 - masklen(s.network)) - 2)::bigint
    FROM synecc.ipam_subnet s
   WHERE s.customer_id = p_customer AND s.kind = 'network' AND family(s.network) = 4 AND masklen(s.network) BETWEEN 8 AND 30 AND s.used_addresses IS NOT NULL
  UNION ALL
  SELECT p_customer, current_date, 'range', r.id, host(r.start_ip) || ' - ' || host(r.end_ip), r.used_addresses, (r.end_ip - r.start_ip + 1)::bigint
    FROM synecc.ddi_range r WHERE r.customer_id = p_customer AND r.kind = 'dhcp' AND r.used_addresses IS NOT NULL AND family(r.start_ip) = 4
  UNION ALL
  SELECT p_customer, current_date, 'site', t.id, t.name, sum(s.used_addresses)::bigint, sum((2 ^ (32 - masklen(s.network)) - 2))::bigint
    FROM synecc.site t JOIN synecc.ipam_subnet s ON s.site_id = t.id AND s.kind = 'network' AND family(s.network) = 4 AND masklen(s.network) BETWEEN 8 AND 30 AND s.used_addresses IS NOT NULL
   WHERE t.customer_id = p_customer GROUP BY t.id, t.name
  UNION ALL
  SELECT p_customer, current_date, 'customer', p_customer, NULL, coalesce(sum(s.used_addresses), 0)::bigint, coalesce(sum((2 ^ (32 - masklen(s.network)) - 2)), 0)::bigint
    FROM synecc.ipam_subnet s
   WHERE s.customer_id = p_customer AND s.kind = 'network' AND family(s.network) = 4 AND masklen(s.network) BETWEEN 8 AND 30 AND s.used_addresses IS NOT NULL
  ON CONFLICT (customer_id, day, object_type, object_id) DO UPDATE SET used = EXCLUDED.used, size = EXCLUDED.size, label = EXCLUDED.label;
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END $$;
REVOKE ALL ON FUNCTION synecc.snapshot_utilisation(uuid) FROM PUBLIC;

-- ---------- DHCP and DNS servers ----------
CREATE TABLE synecc.ddi_server (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id      uuid NOT NULL REFERENCES synecc.customer(id) ON DELETE CASCADE,
  source           text NOT NULL,
  name             text NOT NULL,
  address          inet,
  roles            text[] NOT NULL DEFAULT '{}',
  version          text,
  failover_name    text,
  failover_partner text,
  failover_mode    text,
  failover_state   text,
  UNIQUE (customer_id, source, name)
);
ALTER TABLE synecc.ddi_server ENABLE ROW LEVEL SECURITY;
CREATE POLICY ddi_server_read ON synecc.ddi_server FOR SELECT TO synecc_app
  USING (customer_id = ANY ((SELECT synecc.readable_customers('dhcp'))::uuid[]) OR customer_id = ANY ((SELECT synecc.readable_customers('dns'))::uuid[]));
GRANT SELECT ON synecc.ddi_server TO synecc_app;

-- ---------- IP spaces ----------
-- One row per (source, network view / IP space); spaces with the same name across sources share a canonical space,
-- and the empty view of Microsoft IPAM is the same space as Infoblox "default".
CREATE TABLE synecc.ip_space (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id        uuid NOT NULL REFERENCES synecc.customer(id) ON DELETE CASCADE,
  source             text NOT NULL,
  name               text NOT NULL,
  canonical_space_id uuid REFERENCES synecc.ip_space(id) ON DELETE SET NULL,
  UNIQUE (customer_id, source, name)
);
ALTER TABLE synecc.ipam_subnet ADD COLUMN space_id uuid REFERENCES synecc.ip_space(id) ON DELETE SET NULL;
ALTER TABLE synecc.ip_space ENABLE ROW LEVEL SECURITY;
CREATE POLICY ip_space_read ON synecc.ip_space FOR SELECT TO synecc_app
  USING (customer_id = ANY ((SELECT synecc.readable_customers('ipam'))::uuid[]) OR customer_id = ANY ((SELECT synecc.readable_customers('dhcp'))::uuid[]));
GRANT SELECT ON synecc.ip_space TO synecc_app;

CREATE FUNCTION synecc.refresh_spaces(p_customer uuid) RETURNS integer
LANGUAGE plpgsql VOLATILE SET search_path = synecc, pg_temp AS $$
DECLARE n integer;
BEGIN
  INSERT INTO synecc.ip_space (customer_id, source, name)
  SELECT DISTINCT p_customer, s.source, coalesce(nullif(s.view, ''), 'default') FROM synecc.ipam_subnet s WHERE s.customer_id = p_customer
  ON CONFLICT (customer_id, source, name) DO NOTHING;
  DELETE FROM synecc.ip_space p WHERE p.customer_id = p_customer
     AND NOT EXISTS (SELECT 1 FROM synecc.ipam_subnet s WHERE s.customer_id = p_customer AND s.source = p.source AND coalesce(nullif(s.view, ''), 'default') = p.name);
  -- Canonical space: the first (oldest) space with the same folded name.
  UPDATE synecc.ip_space p SET canonical_space_id = c.id
    FROM (SELECT DISTINCT ON (lower(name)) id, lower(name) AS k FROM synecc.ip_space WHERE customer_id = p_customer ORDER BY lower(name), source, id) c
   WHERE p.customer_id = p_customer AND lower(p.name) = c.k AND p.canonical_space_id IS DISTINCT FROM c.id;
  UPDATE synecc.ipam_subnet s SET space_id = p.id FROM synecc.ip_space p
   WHERE s.customer_id = p_customer AND p.customer_id = p_customer AND p.source = s.source AND p.name = coalesce(nullif(s.view, ''), 'default') AND s.space_id IS DISTINCT FROM p.id;
  SELECT count(*)::int INTO n FROM synecc.ip_space WHERE customer_id = p_customer;
  RETURN n;
END $$;
REVOKE ALL ON FUNCTION synecc.refresh_spaces(uuid) FROM PUBLIC;

-- ---------- Findings lifecycle ----------
ALTER TABLE synecc.finding
  ADD COLUMN dedup_key text,
  ADD COLUMN status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'acknowledged', 'accepted_risk')),
  ADD COLUMN first_seen_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN last_seen_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN acknowledged_by uuid,
  ADD COLUMN acknowledged_at timestamptz,
  ADD COLUMN comment text CHECK (comment IS NULL OR length(comment) <= 2000),
  ADD COLUMN suppression_id uuid;
DELETE FROM synecc.finding;   -- recomputed by the next refresh with keys
CREATE UNIQUE INDEX finding_dedup ON synecc.finding (customer_id, dedup_key);

CREATE TABLE synecc.finding_history (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  customer_id   uuid NOT NULL REFERENCES synecc.customer(id) ON DELETE CASCADE,
  dedup_key     text NOT NULL,
  code          text NOT NULL,
  severity      text NOT NULL,
  catalog_ref   text,
  grant_module  synecc.module NOT NULL,
  object_type   text NOT NULL,
  object_id     uuid,
  subject       text NOT NULL,
  detail        text,
  status        text NOT NULL,
  comment       text,
  first_seen_at timestamptz NOT NULL,
  resolved_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX finding_history_customer_idx ON synecc.finding_history (customer_id, resolved_at DESC);
ALTER TABLE synecc.finding_history ENABLE ROW LEVEL SECURITY;
CREATE POLICY finding_history_read ON synecc.finding_history FOR SELECT TO synecc_app
  USING ((grant_module = 'ipam' AND customer_id = ANY ((SELECT synecc.readable_customers('ipam'))::uuid[]))
      OR (grant_module = 'dhcp' AND customer_id = ANY ((SELECT synecc.readable_customers('dhcp'))::uuid[]))
      OR (grant_module = 'dns' AND customer_id = ANY ((SELECT synecc.readable_customers('dns'))::uuid[]))
      OR (grant_module = 'devices' AND customer_id = ANY ((SELECT synecc.readable_customers('devices'))::uuid[])));
GRANT SELECT ON synecc.finding_history TO synecc_app;

CREATE TABLE synecc.finding_suppression (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id     uuid NOT NULL REFERENCES synecc.customer(id) ON DELETE CASCADE,
  code            text NOT NULL CHECK (code ~ '^[A-Z0-9_]{3,60}$'),
  subject_pattern text CHECK (subject_pattern IS NULL OR length(subject_pattern) <= 300),   -- LIKE pattern; NULL = every object
  grant_module    synecc.module NOT NULL,
  reason          text NOT NULL CHECK (length(btrim(reason)) BETWEEN 3 AND 2000),
  created_by      uuid,
  created_at      timestamptz NOT NULL DEFAULT now(),
  expires_at      timestamptz NOT NULL,
  CHECK (expires_at > created_at AND expires_at <= created_at + interval '366 days')
);
ALTER TABLE synecc.finding_suppression ENABLE ROW LEVEL SECURITY;
CREATE POLICY finding_suppression_read ON synecc.finding_suppression FOR SELECT TO synecc_app
  USING ((SELECT synecc.is_platform_admin())
      OR (grant_module = 'ipam' AND customer_id = ANY ((SELECT synecc.readable_customers('ipam'))::uuid[]))
      OR (grant_module = 'dhcp' AND customer_id = ANY ((SELECT synecc.readable_customers('dhcp'))::uuid[]))
      OR (grant_module = 'dns' AND customer_id = ANY ((SELECT synecc.readable_customers('dns'))::uuid[]))
      OR (grant_module = 'devices' AND customer_id = ANY ((SELECT synecc.readable_customers('devices'))::uuid[])));
GRANT SELECT ON synecc.finding_suppression TO synecc_app;
CREATE TRIGGER finding_suppression_audit AFTER INSERT OR UPDATE OR DELETE ON synecc.finding_suppression FOR EACH ROW EXECUTE FUNCTION synecc.audit_row();

-- True when the caller may act (not only look) on a module of a customer: platform administrator, or an active grant
-- with role operator or customer_admin on that module.
CREATE FUNCTION synecc.can_operate(p_customer uuid, p_module synecc.module) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = synecc, pg_temp AS $$
  SELECT synecc.is_platform_admin() OR EXISTS (
    SELECT 1 FROM synecc.access_grant g
     WHERE g.customer_id = p_customer AND p_module = ANY (g.modules) AND g.role IN ('operator', 'customer_admin')
       AND g.valid_from <= now() AND (g.valid_to IS NULL OR g.valid_to > now())
       AND (g.subject_person_id = synecc.current_person()
            OR g.subject_team_id IN (SELECT tm.team_id FROM synecc.team_member tm WHERE tm.person_id = synecc.current_person())))
$$;
GRANT EXECUTE ON FUNCTION synecc.can_operate(uuid, synecc.module) TO synecc_app;

-- Acknowledge, reopen or accept the risk of a finding. Accepting a risk needs a reason and an expiry (at most a year)
-- and creates a suppression for that check and object, so the finding stays accepted across imports until it expires.
CREATE FUNCTION synecc.set_finding_status(p_finding uuid, p_status text, p_comment text, p_until timestamptz DEFAULT NULL) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = synecc, pg_temp AS $$
DECLARE f synecc.finding; v_sup uuid;
BEGIN
  SELECT * INTO f FROM synecc.finding WHERE id = p_finding;
  IF f.id IS NULL OR NOT (f.customer_id = ANY (synecc.readable_customers(f.grant_module))) THEN
    RAISE EXCEPTION 'finding not found' USING ERRCODE = 'P0002';
  END IF;
  IF p_status NOT IN ('open', 'acknowledged', 'accepted_risk') THEN RAISE EXCEPTION 'invalid status' USING ERRCODE = '22023'; END IF;
  IF NOT synecc.can_operate(f.customer_id, f.grant_module) THEN RAISE EXCEPTION 'operators only' USING ERRCODE = '42501'; END IF;
  IF p_status = 'accepted_risk' THEN
    IF coalesce(length(btrim(p_comment)), 0) < 3 OR p_until IS NULL OR p_until <= now() OR p_until > now() + interval '366 days' THEN
      RAISE EXCEPTION 'a reason and an expiry within a year are required' USING ERRCODE = '22023';
    END IF;
    INSERT INTO synecc.finding_suppression (customer_id, code, subject_pattern, grant_module, reason, created_by, expires_at)
    VALUES (f.customer_id, f.code, replace(replace(replace(f.subject, '\', '\\'), '%', '\%'), '_', '\_'), f.grant_module, btrim(p_comment), synecc.current_person(), p_until)
    RETURNING id INTO v_sup;
  ELSIF f.suppression_id IS NOT NULL THEN
    -- Reopening or acknowledging ends the accepted risk for this object.
    UPDATE synecc.finding_suppression SET expires_at = greatest(created_at + interval '1 second', now()) WHERE id = f.suppression_id;
  END IF;
  UPDATE synecc.finding SET status = p_status, suppression_id = v_sup,
    acknowledged_by = CASE WHEN p_status = 'open' THEN NULL ELSE synecc.current_person() END,
    acknowledged_at = CASE WHEN p_status = 'open' THEN NULL ELSE now() END,
    comment = coalesce(nullif(btrim(p_comment), ''), comment)
   WHERE id = p_finding;
END $$;
GRANT EXECUTE ON FUNCTION synecc.set_finding_status(uuid, text, text, timestamptz) TO synecc_app;

-- ---------- Hygiene checks with customer thresholds (replaces 010) ----------
CREATE OR REPLACE FUNCTION synecc.hygiene_findings(p_customer uuid)
RETURNS TABLE (code text, severity text, module text, object_type text, object_id uuid, subject text, detail text, sources text[])
LANGUAGE plpgsql STABLE SET search_path = synecc, pg_temp AS $$
BEGIN
  -- Same subnet defined in more than one platform (typical during a migration).
  RETURN QUERY
  SELECT 'DUPLICATE_SUBNET_ACROSS_SOURCES', 'warning', 'M05.4', 'subnet', min(s.id::text)::uuid, s.network::text,
         'Defined in ' || count(DISTINCT s.source) || ' platforms: ' || string_agg(DISTINCT s.source, ', '), array_agg(DISTINCT s.source)
    FROM synecc.ipam_subnet s WHERE s.customer_id = p_customer AND s.kind = 'network'
   GROUP BY s.network HAVING count(DISTINCT s.source) > 1;

  -- A network defined inside another network of the same platform (not a container).
  RETURN QUERY
  SELECT 'NESTED_NETWORK', 'warning', 'M05.4', 'subnet', inner_s.id, inner_s.network::text,
         'Inside network ' || outer_s.network::text || coalesce(' (' || outer_s.name || ')', ''), ARRAY[inner_s.source]
    FROM synecc.ipam_subnet inner_s
    JOIN synecc.ipam_subnet outer_s ON outer_s.customer_id = inner_s.customer_id AND outer_s.source = inner_s.source
     AND outer_s.kind = 'network' AND inner_s.network << outer_s.network
   WHERE inner_s.customer_id = p_customer AND inner_s.kind = 'network';

  -- Same address with different MAC addresses (in one or several platforms).
  RETURN QUERY
  SELECT 'IP_CONFLICT', 'critical', 'M05.4', 'address', min(a.id::text)::uuid, host(a.ip),
         'MAC addresses ' || string_agg(DISTINCT a.mac, ', ') || ' claim this address', array_agg(DISTINCT a.source)
    FROM synecc.ipam_address a WHERE a.customer_id = p_customer AND a.mac IS NOT NULL
   GROUP BY a.ip HAVING count(DISTINCT a.mac) > 1;

  -- One MAC address on several IP addresses.
  RETURN QUERY
  SELECT 'DUPLICATE_MAC', 'warning', 'M06.5', 'address', min(a.id::text)::uuid, a.mac,
         'Seen on ' || count(DISTINCT a.ip) || ' addresses: ' || left(string_agg(DISTINCT host(a.ip), ', '), 200), array_agg(DISTINCT a.source)
    FROM synecc.ipam_address a WHERE a.customer_id = p_customer AND a.mac IS NOT NULL
   GROUP BY a.mac HAVING count(DISTINCT a.ip) > 1;

  -- Utilisation of IPv4 networks against the customer's thresholds (default 80% warning, 95% critical), and unused.
  RETURN QUERY
  WITH c AS (SELECT util_warn, util_crit FROM synecc.customer WHERE id = p_customer),
  u AS (
    SELECT s.id, s.network, s.name, s.source, masklen(s.network) AS len, s.used_addresses AS used, 100.0 * s.used_addresses / (2 ^ (32 - masklen(s.network)) - 2) AS pct
      FROM synecc.ipam_subnet s
     WHERE s.customer_id = p_customer AND s.kind = 'network' AND family(s.network) = 4 AND masklen(s.network) BETWEEN 8 AND 30 AND s.used_addresses IS NOT NULL
  )
  SELECT CASE WHEN u.used = 0 THEN 'SUBNET_UNUSED' WHEN u.pct >= c.util_crit THEN 'SUBNET_FULL' ELSE 'SUBNET_HIGH' END,
         CASE WHEN u.used = 0 THEN 'info' WHEN u.pct >= c.util_crit THEN 'critical' ELSE 'warning' END,
         CASE WHEN u.used = 0 THEN 'M05.5' ELSE 'M05.1' END, 'subnet', u.id, u.network::text,
         CASE WHEN u.used = 0 THEN 'No address in use: candidate for reclamation' || coalesce(' (' || u.name || ')', '')
              ELSE u.used || ' of ' || (2 ^ (32 - u.len) - 2)::bigint || ' usable addresses in use (' || round(u.pct) || '%, thresholds ' || c.util_warn || '/' || c.util_crit || '%)' END,
         ARRAY[u.source]
    FROM u CROSS JOIN c WHERE u.used = 0 OR u.pct >= c.util_warn;

  -- DHCP ranges that cross their subnet boundary.
  RETURN QUERY
  SELECT 'DHCP_RANGE_OUTSIDE_SUBNET', 'warning', 'M06.4', 'range', r.id, host(r.start_ip) || ' - ' || host(r.end_ip),
         coalesce(r.name || ': ', '') || 'no single subnet contains the whole range', ARRAY[r.source]
    FROM synecc.ddi_range r
   WHERE r.customer_id = p_customer AND r.kind = 'dhcp'
     AND NOT EXISTS (SELECT 1 FROM synecc.ipam_subnet s WHERE s.customer_id = r.customer_id AND s.kind = 'network'
                      AND s.network >>= r.start_ip AND s.network >>= r.end_ip);

  -- Overlapping DHCP ranges in the same platform.
  RETURN QUERY
  SELECT 'DHCP_RANGE_OVERLAP', 'warning', 'M06.4', 'range', r2.id, host(r2.start_ip) || ' - ' || host(r2.end_ip),
         'Overlaps ' || host(r1.start_ip) || ' - ' || host(r1.end_ip) || coalesce(' (' || r1.name || ')', ''), ARRAY[r2.source]
    FROM synecc.ddi_range r1
    JOIN synecc.ddi_range r2 ON r2.customer_id = r1.customer_id AND r2.source = r1.source AND r2.kind = 'dhcp'
     AND (r1.start_ip < r2.start_ip OR (r1.start_ip = r2.start_ip AND r1.id < r2.id))
     AND family(r1.start_ip) = family(r2.start_ip) AND r1.start_ip <= r2.end_ip AND r2.start_ip <= r1.end_ip
   WHERE r1.customer_id = p_customer AND r1.kind = 'dhcp';

  -- Fixed or host addresses inside a dynamic pool of the same platform (the pool can lease them out).
  RETURN QUERY
  SELECT 'FIXED_IN_DHCP_POOL', 'warning', 'M06.2', 'address', a.id, host(a.ip),
         'Fixed address inside DHCP range ' || host(r.start_ip) || ' - ' || host(r.end_ip), ARRAY[a.source]
    FROM synecc.ipam_address a
    JOIN synecc.ddi_range r ON r.customer_id = a.customer_id AND r.source = a.source AND r.kind = 'dhcp'
     AND a.ip BETWEEN r.start_ip AND r.end_ip AND family(a.ip) = family(r.start_ip)
   WHERE a.customer_id = p_customer AND a.kind IN ('fixed', 'host');

  -- Forward records without a reverse record, and stale records outside every subnet.
  RETURN QUERY
  SELECT 'A_WITHOUT_PTR', 'warning', 'M07', 'record', d.id, d.name, host(d.ip) || ' has no PTR record', ARRAY[d.source]
    FROM synecc.dns_record d
   WHERE d.customer_id = p_customer AND d.type IN ('A', 'AAAA') AND d.ip IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM synecc.dns_record p WHERE p.customer_id = d.customer_id AND p.type = 'PTR' AND p.ip = d.ip);
  RETURN QUERY
  SELECT 'OUTSIDE_SUBNETS', 'warning', 'M05.7', 'record', d.id, d.name, host(d.ip) || ' is not inside any known subnet (stale record?)', ARRAY[d.source]
    FROM synecc.dns_record d
   WHERE d.customer_id = p_customer AND d.type IN ('A', 'AAAA') AND d.ip IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM synecc.ipam_subnet s WHERE s.customer_id = d.customer_id AND s.kind = 'network' AND s.network >>= d.ip);

  -- CNAMEs pointing to a name inside the customer's own zones that does not exist.
  RETURN QUERY
  SELECT 'CNAME_DANGLING', 'warning', 'M07.3', 'record', c.id, c.name, 'Points to ' || c.value || ', which does not exist', ARRAY[c.source]
    FROM synecc.dns_record c
   WHERE c.customer_id = p_customer AND c.type = 'CNAME'
     AND EXISTS (SELECT 1 FROM synecc.dns_zone z WHERE z.customer_id = c.customer_id AND (c.value = z.fqdn OR c.value LIKE '%.' || z.fqdn))
     AND NOT EXISTS (SELECT 1 FROM synecc.dns_record t WHERE t.customer_id = c.customer_id AND t.name = c.value);

  -- Zones without records, and public zones without DNSSEC.
  RETURN QUERY
  SELECT 'ZONE_EMPTY', 'info', 'M07.1', 'zone', z.id, z.fqdn, 'Zone has no records', ARRAY[z.source]
    FROM synecc.dns_zone z
   WHERE z.customer_id = p_customer AND z.kind IN ('authoritative', 'reverse')
     AND NOT EXISTS (SELECT 1 FROM synecc.dns_record d WHERE d.customer_id = z.customer_id AND (d.zone = z.fqdn OR d.name = z.fqdn OR d.name LIKE '%.' || z.fqdn));
  RETURN QUERY
  SELECT 'ZONE_UNSIGNED_PUBLIC', 'info', 'M07.4', 'zone', z.id, z.fqdn, 'Public zone is not signed with DNSSEC', ARRAY[z.source]
    FROM synecc.dns_zone z
   WHERE z.customer_id = p_customer AND z.kind = 'authoritative' AND z.signed IS FALSE AND z.fqdn ~ '^[^.]+\.[^.]+$';

  -- IPv6 subnets with addresses but no AAAA record inside.
  RETURN QUERY
  SELECT 'IPV6_NO_DNS', 'info', 'M05.6', 'subnet', s.id, s.network::text, 'Addresses in use but no AAAA record', ARRAY[s.source]
    FROM synecc.ipam_subnet s
   WHERE s.customer_id = p_customer AND s.kind = 'network' AND family(s.network) = 6
     AND EXISTS (SELECT 1 FROM synecc.ipam_address a WHERE a.customer_id = s.customer_id AND a.ip << s.network)
     AND NOT EXISTS (SELECT 1 FROM synecc.dns_record d WHERE d.customer_id = s.customer_id AND d.type = 'AAAA' AND d.ip << s.network);
END $$;

-- ---------- Links and usage computed after each load ----------
-- DHCP range usage (addresses recorded inside the range plus active leases) and the zone of each DNS record.
CREATE FUNCTION synecc.refresh_links(p_customer uuid) RETURNS integer
LANGUAGE plpgsql VOLATILE SET search_path = synecc, pg_temp AS $$
DECLARE n integer;
BEGIN
  UPDATE synecc.ddi_range r SET used_addresses = u.n
    FROM (SELECT r2.id, (SELECT count(*) FROM (
              SELECT a.ip FROM synecc.ipam_address a
               WHERE a.customer_id = r2.customer_id AND a.subnet_id = r2.subnet_id AND family(a.ip) = family(r2.start_ip) AND a.ip BETWEEN r2.start_ip AND r2.end_ip
              UNION
              SELECT l.ip FROM synecc.dhcp_lease l WHERE l.range_id = r2.id AND l.state = 'active') z)::int AS n
            FROM synecc.ddi_range r2 WHERE r2.customer_id = p_customer AND r2.kind = 'dhcp') u
   WHERE r.id = u.id AND r.used_addresses IS DISTINCT FROM u.n;
  GET DIAGNOSTICS n = ROW_COUNT;
  UPDATE synecc.dns_record d SET zone_id = z.id
    FROM synecc.dns_zone z
   WHERE d.customer_id = p_customer AND z.customer_id = p_customer AND z.source = d.source AND z.view = d.view AND z.fqdn = d.zone AND d.zone_id IS DISTINCT FROM z.id;
  RETURN n;
END $$;
REVOKE ALL ON FUNCTION synecc.refresh_links(uuid) FROM PUBLIC;

-- ---------- Checks added by the brief ----------
CREATE FUNCTION synecc.ddi_findings(p_customer uuid)
RETURNS TABLE (code text, severity text, module text, object_type text, object_id uuid, subject text, detail text, sources text[])
LANGUAGE sql STABLE SET search_path = synecc, pg_temp AS $$
  WITH c AS (SELECT util_warn, util_crit FROM synecc.customer WHERE id = p_customer)
  -- DHCP ranges at or above the customer's thresholds.
  SELECT CASE WHEN 100.0 * r.used_addresses / (r.end_ip - r.start_ip + 1) >= c.util_crit THEN 'DHCP_RANGE_FULL' ELSE 'DHCP_RANGE_HIGH' END,
         CASE WHEN 100.0 * r.used_addresses / (r.end_ip - r.start_ip + 1) >= c.util_crit THEN 'critical' ELSE 'warning' END,
         'M06.1', 'range', r.id, host(r.start_ip) || ' - ' || host(r.end_ip),
         coalesce(r.name || ': ', '') || r.used_addresses || ' of ' || (r.end_ip - r.start_ip + 1) || ' addresses in use (' || round(100.0 * r.used_addresses / (r.end_ip - r.start_ip + 1)) || '%, thresholds '
           || c.util_warn || '/' || c.util_crit || '%)', ARRAY[r.source]
    FROM synecc.ddi_range r CROSS JOIN c
   WHERE r.customer_id = p_customer AND r.kind = 'dhcp' AND family(r.start_ip) = 4 AND r.used_addresses IS NOT NULL
     AND 100.0 * r.used_addresses / (r.end_ip - r.start_ip + 1) >= c.util_warn
  UNION ALL
  -- Dynamic records not refreshed within the zone's aging intervals (Microsoft default 7 + 7 days), or never queried for a year.
  SELECT 'DNS_RECORD_STALE', 'info', 'M07.2', 'record', d.id, d.name,
         CASE WHEN d.dynamic AND d.aging_timestamp IS NOT NULL
              THEN 'Dynamic record last refreshed ' || to_char(d.aging_timestamp, 'YYYY-MM-DD') || ' (zone aging ' || coalesce(z.no_refresh_hours, 168) / 24 || ' + ' || coalesce(z.refresh_hours, 168) / 24 || ' days)'
              ELSE 'Not queried since ' || to_char(d.last_queried_at, 'YYYY-MM-DD') END, ARRAY[d.source]
    FROM synecc.dns_record d LEFT JOIN synecc.dns_zone z ON z.id = d.zone_id
   WHERE d.customer_id = p_customer
     AND ((d.dynamic AND d.aging_timestamp < now() - make_interval(hours => coalesce(z.no_refresh_hours, 168) + coalesce(z.refresh_hours, 168)))
          OR d.last_queried_at < now() - interval '365 days')
  UNION ALL
  -- Scope or range options that override the server value of a standard option (DNS servers, domain name, NTP, WINS, TFTP).
  SELECT 'DHCP_OPTION_DRIFT', 'info', 'M06.3', 'option', o.id, coalesce(o.target, '') || ' option ' || o.code,
         'Option ' || o.code || coalesce(' (' || o.name || ')', '') || ' is ' || o.value || ' here but ' || srv.value || ' on server ' || coalesce(srv.server, srv.target, ''), ARRAY[o.source]
    FROM synecc.dhcp_option o
    JOIN LATERAL (SELECT s.value, s.server, s.target FROM synecc.dhcp_option s
                   WHERE s.customer_id = o.customer_id AND s.source = o.source AND s.level = 'server' AND s.code = o.code AND s.vendor_class IS NOT DISTINCT FROM o.vendor_class
                   ORDER BY (s.server IS NOT DISTINCT FROM o.server) DESC LIMIT 1) srv ON true
   WHERE o.customer_id = p_customer AND o.level IN ('network', 'range') AND o.code IN (6, 15, 42, 44, 66)
     AND regexp_replace(lower(o.value), '[\s,;]+', ',', 'g') <> regexp_replace(lower(srv.value), '[\s,;]+', ',', 'g')
  UNION ALL
  -- DHCP failover relationships that are not in normal state.
  SELECT 'DHCP_FAILOVER_DEGRADED', 'critical', 'M06.4', 'server', v.id, v.name,
         'Failover ' || coalesce(v.failover_name || ' ', '') || 'with ' || coalesce(v.failover_partner, 'its partner') || ' is ' || v.failover_state, ARRAY[v.source]
    FROM synecc.ddi_server v
   WHERE v.customer_id = p_customer AND v.failover_state IS NOT NULL AND lower(v.failover_state) NOT IN ('normal', 'ok')
$$;
REVOKE ALL ON FUNCTION synecc.ddi_findings(uuid) FROM PUBLIC;

ALTER TABLE synecc.finding DROP CONSTRAINT finding_object_type_check;
ALTER TABLE synecc.finding ADD CONSTRAINT finding_object_type_check
  CHECK (object_type IN ('subnet', 'address', 'range', 'record', 'zone', 'device', 'site', 'option', 'lease', 'server'));

-- Findings with a lifecycle: refresh last seen on what is still true, open what is new, move what disappeared to the
-- history, and apply accepted risks (suppressions) until they expire.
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
                  UNION ALL SELECT * FROM synecc.ddi_findings(p_customer)) x) h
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

-- ---------- Alerts ignore accepted risks; partial imports count as fresh data ----------
CREATE OR REPLACE FUNCTION synecc.evaluate_alerts(p_customer uuid) RETURNS integer
LANGUAGE plpgsql VOLATILE SET search_path = synecc, pg_temp AS $$
DECLARE n integer;
BEGIN
  CREATE TEMP TABLE IF NOT EXISTS _alert_now (rule_id uuid, dedup_key text, severity text, title text, detail text, object_type text, object_id uuid) ON COMMIT DROP;
  DELETE FROM _alert_now;

  -- Subnet utilisation at or above the rule threshold (IPv4 networks).
  INSERT INTO _alert_now
  SELECT r.id, 'util:' || s.id || ':' || r.id, r.severity,
         'Subnet ' || s.network || ' at ' || round(100.0 * s.used_addresses / (2 ^ (32 - masklen(s.network)) - 2)) || '%',
         coalesce(s.name || ': ', '') || s.used_addresses || ' of ' || (2 ^ (32 - masklen(s.network)) - 2)::bigint || ' usable addresses in use (threshold ' || (r.params ->> 'threshold') || '%)',
         'subnet', s.id
    FROM synecc.alert_rule r
    JOIN synecc.ipam_subnet s ON s.customer_id = p_customer AND s.kind = 'network' AND family(s.network) = 4 AND masklen(s.network) BETWEEN 8 AND 30
   WHERE r.enabled AND r.kind = 'subnet_utilisation' AND (r.customer_id IS NULL OR r.customer_id = p_customer)
     AND s.used_addresses IS NOT NULL
     AND 100.0 * s.used_addresses / (2 ^ (32 - masklen(s.network)) - 2) >= coalesce((r.params ->> 'threshold')::numeric, 90);

  -- Findings of the listed codes.
  INSERT INTO _alert_now
  SELECT r.id, 'finding:' || f.code || ':' || coalesce(f.object_id::text, f.subject), r.severity,
         f.code || ': ' || f.subject, f.detail, f.object_type, f.object_id
    FROM synecc.alert_rule r
    JOIN synecc.finding f ON f.customer_id = p_customer AND f.status <> 'accepted_risk' AND f.code IN (SELECT jsonb_array_elements_text(r.params -> 'codes'))
   WHERE r.enabled AND r.kind = 'finding' AND (r.customer_id IS NULL OR r.customer_id = p_customer);

  -- Connectors whose last run failed.
  INSERT INTO _alert_now
  SELECT r.id, 'connector:' || c.id, r.severity, 'Connector failed: ' || c.name, coalesce(c.last_message, ''), NULL, NULL
    FROM synecc.alert_rule r
    JOIN synecc.connector c ON c.customer_id = p_customer AND c.enabled AND c.last_status = 'failed'
   WHERE r.enabled AND r.kind = 'connector_failure' AND (r.customer_id IS NULL OR r.customer_id = p_customer);

  -- Sources not refreshed for longer than the rule allows.
  INSERT INTO _alert_now
  SELECT r.id, 'stale:' || i.source, r.severity, 'Data not refreshed: ' || i.source,
         'Last successful import ' || to_char(i.last, 'YYYY-MM-DD HH24:MI') || ' UTC (limit ' || (r.params ->> 'hours') || ' h)', NULL, NULL
    FROM synecc.alert_rule r
    JOIN (SELECT source, max(finished_at) AS last FROM synecc.import_run WHERE customer_id = p_customer AND status IN ('succeeded', 'partial') GROUP BY source) i
      ON i.last < now() - make_interval(hours => coalesce((r.params ->> 'hours')::int, 48))
   WHERE r.enabled AND r.kind = 'stale_data' AND (r.customer_id IS NULL OR r.customer_id = p_customer);

  -- Refresh still-active alerts, open new ones (one active alert per key).
  UPDATE synecc.alert a SET last_seen = now(), severity = n2.severity, title = n2.title, detail = n2.detail
    FROM _alert_now n2 WHERE a.customer_id = p_customer AND a.status <> 'resolved' AND a.dedup_key = n2.dedup_key;
  INSERT INTO synecc.alert (customer_id, rule_id, dedup_key, severity, title, detail, object_type, object_id)
  SELECT DISTINCT ON (n2.dedup_key) p_customer, n2.rule_id, n2.dedup_key, n2.severity, n2.title, n2.detail, n2.object_type, n2.object_id
    FROM _alert_now n2
   WHERE NOT EXISTS (SELECT 1 FROM synecc.alert a WHERE a.customer_id = p_customer AND a.status <> 'resolved' AND a.dedup_key = n2.dedup_key);
  -- Resolve automatically what is no longer true.
  UPDATE synecc.alert a SET status = 'resolved', resolved_at = now(), resolved_by = NULL
   WHERE a.customer_id = p_customer AND a.status <> 'resolved' AND NOT EXISTS (SELECT 1 FROM _alert_now n2 WHERE n2.dedup_key = a.dedup_key);

  SELECT count(*) INTO n FROM synecc.alert WHERE customer_id = p_customer AND status <> 'resolved';
  RETURN n;
END $$;
