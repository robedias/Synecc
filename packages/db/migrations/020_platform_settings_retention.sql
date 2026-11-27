-- SyNECC 020: platform defaults and retention (catalogue M19.2, M19.3).
-- Defaults used for new companies and new connectors, and how long history is kept. Administrators change them;
-- the worker applies retention once a day. The audit trail is never purged here (it is evidence).

CREATE TABLE synecc.platform_setting (
  key        text PRIMARY KEY CHECK (key ~ '^[a-z][a-z0-9_.]{2,60}$'),
  value      jsonb NOT NULL,
  updated_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO synecc.platform_setting (key, value) VALUES
  ('defaults.util_warn', '80'), ('defaults.util_crit', '95'), ('defaults.connector_interval_minutes', '1440'),
  ('retention.object_change_days', '365'), ('retention.finding_history_days', '730'), ('retention.import_error_days', '90'),
  ('retention.utilisation_snapshot_days', '730'), ('retention.import_run_days', '365'), ('retention.alert_resolved_days', '365');

ALTER TABLE synecc.platform_setting ENABLE ROW LEVEL SECURITY;
-- Defaults are not customer data: every signed-in person may read them; only administrators change defaults and
-- retention (state.* keys are written by the worker only).
CREATE POLICY platform_setting_read ON synecc.platform_setting FOR SELECT TO synecc_app USING (synecc.current_person() IS NOT NULL);
CREATE POLICY platform_setting_write ON synecc.platform_setting FOR UPDATE TO synecc_app
  USING ((SELECT synecc.is_platform_admin()) AND key !~ '^state\.') WITH CHECK ((SELECT synecc.is_platform_admin()) AND key !~ '^state\.');
GRANT SELECT, UPDATE (value, updated_by, updated_at) ON synecc.platform_setting TO synecc_app;
CREATE TRIGGER platform_setting_audit AFTER INSERT OR UPDATE OR DELETE ON synecc.platform_setting FOR EACH ROW EXECUTE FUNCTION synecc.audit_row();

-- audit_row() keys on "id"; settings are keyed by "key".
CREATE OR REPLACE FUNCTION synecc.audit_row() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = synecc, pg_temp AS $$
DECLARE
  v_old jsonb := CASE WHEN TG_OP IN ('UPDATE', 'DELETE') THEN to_jsonb(OLD) END;
  v_new jsonb := CASE WHEN TG_OP IN ('INSERT', 'UPDATE') THEN to_jsonb(NEW) END;
  v_id text := coalesce(coalesce(v_new, v_old) ->> 'id', coalesce(v_new, v_old) ->> 'key');
BEGIN
  IF v_id IS NULL THEN  -- team_member has a composite key
    v_id := coalesce(v_new, v_old) ->> 'team_id' || ':' || (coalesce(v_new, v_old) ->> 'person_id');
  END IF;
  INSERT INTO synecc.audit_event (actor_id, action, entity, entity_id, before, after)
  VALUES (synecc.current_person(), lower(TG_OP), TG_TABLE_NAME, v_id, v_old, v_new);
  RETURN NULL;
END $$;

CREATE FUNCTION synecc.setting_int(p_key text, p_default integer) RETURNS integer
LANGUAGE sql STABLE SET search_path = synecc, pg_temp AS $$
  SELECT coalesce((SELECT CASE WHEN jsonb_typeof(value) = 'number' THEN value::text::integer END FROM synecc.platform_setting WHERE key = p_key), p_default)
$$;
GRANT EXECUTE ON FUNCTION synecc.setting_int(text, integer) TO synecc_app;

-- New companies take the default thresholds.
ALTER TABLE synecc.customer ALTER COLUMN util_warn SET DEFAULT 80, ALTER COLUMN util_crit SET DEFAULT 95;
CREATE FUNCTION synecc.customer_defaults() RETURNS trigger
LANGUAGE plpgsql SET search_path = synecc, pg_temp AS $$
BEGIN
  IF TG_OP = 'INSERT' AND NEW.util_warn = 80 AND NEW.util_crit = 95 THEN
    NEW.util_warn := synecc.setting_int('defaults.util_warn', 80);
    NEW.util_crit := synecc.setting_int('defaults.util_crit', 95);
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER customer_defaults BEFORE INSERT ON synecc.customer FOR EACH ROW EXECUTE FUNCTION synecc.customer_defaults();

-- Retention: removes history older than the configured days. Returns the rows removed per table. Worker only.
CREATE FUNCTION synecc.apply_retention() RETURNS jsonb
LANGUAGE plpgsql VOLATILE SET search_path = synecc, pg_temp AS $$
DECLARE r jsonb := '{}'; n integer;
BEGIN
  DELETE FROM synecc.object_change WHERE at < now() - make_interval(days => synecc.setting_int('retention.object_change_days', 365));
  GET DIAGNOSTICS n = ROW_COUNT; r := r || jsonb_build_object('object_change', n);
  DELETE FROM synecc.finding_history WHERE resolved_at < now() - make_interval(days => synecc.setting_int('retention.finding_history_days', 730));
  GET DIAGNOSTICS n = ROW_COUNT; r := r || jsonb_build_object('finding_history', n);
  DELETE FROM synecc.import_error WHERE at < now() - make_interval(days => synecc.setting_int('retention.import_error_days', 90));
  GET DIAGNOSTICS n = ROW_COUNT; r := r || jsonb_build_object('import_error', n);
  DELETE FROM synecc.utilisation_snapshot WHERE day < current_date - synecc.setting_int('retention.utilisation_snapshot_days', 730);
  GET DIAGNOSTICS n = ROW_COUNT; r := r || jsonb_build_object('utilisation_snapshot', n);
  -- Import runs: keep the latest successful run of every source whatever its age (it explains the current data).
  DELETE FROM synecc.import_run i WHERE i.started_at < now() - make_interval(days => synecc.setting_int('retention.import_run_days', 365))
     AND i.id NOT IN (SELECT DISTINCT ON (customer_id, source) id FROM synecc.import_run WHERE status IN ('succeeded', 'partial') ORDER BY customer_id, source, started_at DESC);
  GET DIAGNOSTICS n = ROW_COUNT; r := r || jsonb_build_object('import_run', n);
  DELETE FROM synecc.alert WHERE status = 'resolved' AND resolved_at < now() - make_interval(days => synecc.setting_int('retention.alert_resolved_days', 365));
  GET DIAGNOSTICS n = ROW_COUNT; r := r || jsonb_build_object('alert', n);
  INSERT INTO synecc.platform_setting (key, value) VALUES ('state.last_retention', jsonb_build_object('at', now(), 'removed', r))
  ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now();
  RETURN r;
END $$;
REVOKE ALL ON FUNCTION synecc.apply_retention() FROM PUBLIC;

-- Health for administrators (M19.3): database, migrations, worker activity, connectors, imports, retention.
CREATE FUNCTION synecc.system_health() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = synecc, pg_temp AS $$
BEGIN
  IF NOT synecc.is_platform_admin() THEN RAISE EXCEPTION 'administrators only' USING ERRCODE = '42501'; END IF;
  RETURN jsonb_build_object(
    'database', jsonb_build_object('version', current_setting('server_version'), 'sizeBytes', pg_database_size(current_database()), 'now', now()),
    'migrations', (SELECT jsonb_build_object('count', count(*), 'last', max(name), 'lastAt', max(applied_at)) FROM public.synecc_migrations),
    'imports', (SELECT jsonb_build_object('last', max(finished_at), 'last24h', count(*) FILTER (WHERE started_at > now() - interval '24 hours'),
                  'failed24h', count(*) FILTER (WHERE status = 'failed' AND started_at > now() - interval '24 hours'),
                  'partial24h', count(*) FILTER (WHERE status = 'partial' AND started_at > now() - interval '24 hours'),
                  'running', count(*) FILTER (WHERE status = 'running')) FROM synecc.import_run),
    'connectors', (SELECT jsonb_build_object('total', count(*), 'enabled', count(*) FILTER (WHERE enabled), 'failed', count(*) FILTER (WHERE enabled AND last_status = 'failed'),
                  'overdue', count(*) FILTER (WHERE enabled AND next_run_at < now() - interval '30 minutes'), 'lastRun', max(last_run_at)) FROM synecc.connector),
    'alerts', (SELECT jsonb_build_object('open', count(*) FILTER (WHERE status = 'open'), 'lastSeen', max(last_seen)) FROM synecc.alert),
    'retention', (SELECT value FROM synecc.platform_setting WHERE key = 'state.last_retention'),
    'worker', (SELECT value FROM synecc.platform_setting WHERE key = 'state.worker_heartbeat'),
    'people', (SELECT jsonb_build_object('active', count(*) FILTER (WHERE status = 'active'), 'admins', count(*) FILTER (WHERE is_platform_admin AND status = 'active')) FROM synecc.person)
  );
END $$;
GRANT EXECUTE ON FUNCTION synecc.system_health() TO synecc_app;
