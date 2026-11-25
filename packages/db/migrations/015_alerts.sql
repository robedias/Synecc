-- SyNECC 015: alert rules and alert feed (catalogue M14.1, M14.2).
-- Rules are global (customer_id NULL) or per company and are managed by platform administrators.
-- The worker evaluates them; each condition opens one alert (deduplicated by key) and resolves it automatically when
-- the condition disappears. People with the 'alerts' grant read alerts and can acknowledge, resolve and comment.

CREATE TABLE synecc.alert_rule (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id  uuid REFERENCES synecc.customer(id) ON DELETE CASCADE,  -- NULL = every company
  name         text NOT NULL CHECK (length(name) BETWEEN 1 AND 120),
  kind         text NOT NULL CHECK (kind IN ('subnet_utilisation', 'finding', 'connector_failure', 'stale_data')),
  params       jsonb NOT NULL DEFAULT '{}',   -- {threshold: 90} | {codes: [...]} | {hours: 48}
  severity     text NOT NULL DEFAULT 'warning' CHECK (severity IN ('critical', 'warning', 'info')),
  enabled      boolean NOT NULL DEFAULT true,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE synecc.alert (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id   uuid NOT NULL REFERENCES synecc.customer(id) ON DELETE CASCADE,
  rule_id       uuid REFERENCES synecc.alert_rule(id) ON DELETE SET NULL,
  dedup_key     text NOT NULL,
  severity      text NOT NULL CHECK (severity IN ('critical', 'warning', 'info')),
  title         text NOT NULL,
  detail        text NOT NULL DEFAULT '',
  object_type   text,
  object_id     uuid,
  status        text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'acknowledged', 'resolved')),
  first_seen    timestamptz NOT NULL DEFAULT now(),
  last_seen     timestamptz NOT NULL DEFAULT now(),
  acknowledged_by uuid,
  acknowledged_at timestamptz,
  resolved_at   timestamptz,
  resolved_by   uuid,           -- NULL with resolved_at set = resolved automatically
  comment       text
);
CREATE UNIQUE INDEX alert_active_key ON synecc.alert (customer_id, dedup_key) WHERE status <> 'resolved';
CREATE INDEX alert_customer_status_idx ON synecc.alert (customer_id, status, last_seen DESC);

ALTER TABLE synecc.alert_rule ENABLE ROW LEVEL SECURITY;
CREATE POLICY alert_rule_read ON synecc.alert_rule FOR SELECT TO synecc_app
  USING ((SELECT synecc.is_platform_admin()) OR customer_id IS NULL OR customer_id = ANY ((SELECT synecc.readable_customers('alerts'))::uuid[]));
CREATE POLICY alert_rule_admin_ins ON synecc.alert_rule FOR INSERT TO synecc_app WITH CHECK ((SELECT synecc.is_platform_admin()));
CREATE POLICY alert_rule_admin_upd ON synecc.alert_rule FOR UPDATE TO synecc_app USING ((SELECT synecc.is_platform_admin())) WITH CHECK ((SELECT synecc.is_platform_admin()));
CREATE POLICY alert_rule_admin_del ON synecc.alert_rule FOR DELETE TO synecc_app USING ((SELECT synecc.is_platform_admin()));
GRANT SELECT, INSERT, UPDATE, DELETE ON synecc.alert_rule TO synecc_app;

ALTER TABLE synecc.alert ENABLE ROW LEVEL SECURITY;
CREATE POLICY alert_read ON synecc.alert FOR SELECT TO synecc_app
  USING (customer_id = ANY ((SELECT synecc.readable_customers('alerts'))::uuid[]));
GRANT SELECT ON synecc.alert TO synecc_app;

-- Acknowledge / resolve / comment: anyone who can read the alert. Only these columns change.
CREATE FUNCTION synecc.update_alert(p_alert uuid, p_status text, p_comment text) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = synecc, pg_temp AS $$
DECLARE v_customer uuid;
BEGIN
  SELECT customer_id INTO v_customer FROM synecc.alert WHERE id = p_alert;
  IF v_customer IS NULL OR NOT (v_customer = ANY (synecc.readable_customers('alerts'))) THEN
    RAISE EXCEPTION 'alert not found' USING ERRCODE = 'P0002';
  END IF;
  IF p_status NOT IN ('acknowledged', 'resolved', 'open') THEN RAISE EXCEPTION 'invalid status' USING ERRCODE = '22023'; END IF;
  UPDATE synecc.alert SET
    status = p_status,
    acknowledged_by = CASE WHEN p_status = 'acknowledged' THEN synecc.current_person() ELSE acknowledged_by END,
    acknowledged_at = CASE WHEN p_status = 'acknowledged' THEN now() ELSE acknowledged_at END,
    resolved_by = CASE WHEN p_status = 'resolved' THEN synecc.current_person() ELSE NULL END,
    resolved_at = CASE WHEN p_status = 'resolved' THEN now() ELSE NULL END,
    comment = coalesce(nullif(trim(p_comment), ''), comment)
  WHERE id = p_alert;
END $$;
GRANT EXECUTE ON FUNCTION synecc.update_alert(uuid, text, text) TO synecc_app;

-- Evaluation (worker, owner connection). Returns the number of open alerts after evaluation.
CREATE FUNCTION synecc.evaluate_alerts(p_customer uuid) RETURNS integer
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
    JOIN synecc.finding f ON f.customer_id = p_customer AND f.code IN (SELECT jsonb_array_elements_text(r.params -> 'codes'))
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
    JOIN (SELECT source, max(finished_at) AS last FROM synecc.import_run WHERE customer_id = p_customer AND status = 'succeeded' GROUP BY source) i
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
REVOKE ALL ON FUNCTION synecc.evaluate_alerts(uuid) FROM PUBLIC;

CREATE TRIGGER alert_rule_audit AFTER INSERT OR UPDATE OR DELETE ON synecc.alert_rule FOR EACH ROW EXECUTE FUNCTION synecc.audit_row();

-- Default rules (every company); administrators can change or disable them.
INSERT INTO synecc.alert_rule (name, kind, params, severity) VALUES
  ('Subnet 90% full', 'subnet_utilisation', '{"threshold": 90}', 'warning'),
  ('Critical findings', 'finding', '{"codes": ["IP_CONFLICT", "LICENCE_EXPIRED", "DEVICE_DOWN"]}', 'critical'),
  ('Connector failed', 'connector_failure', '{}', 'critical'),
  ('Data older than 48 hours', 'stale_data', '{"hours": 48}', 'warning');
