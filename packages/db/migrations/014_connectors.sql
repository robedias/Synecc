-- SyNECC 014: connector registry (catalogue M04.1, M04.5). One row per platform source of a customer.
-- Credentials are stored encrypted by the application (AES-256-GCM, key outside the database) and the application
-- role cannot even SELECT the ciphertext column; only the worker (owner connection) and the API's dedicated
-- SECURITY DEFINER functions touch it. Administrators manage connectors; granted people can see their status.

CREATE TABLE synecc.connector (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id        uuid NOT NULL REFERENCES synecc.customer(id) ON DELETE CASCADE,
  name               text NOT NULL CHECK (length(name) BETWEEN 1 AND 120),
  kind               text NOT NULL CHECK (kind IN ('infoblox-wapi', 'infoblox-uddi', 'microsoft-collector')),
  base_url           text CHECK (base_url IS NULL OR base_url ~ '^https://[^\s/$.?#].[^\s]*$'),
  username           text,
  secret_ciphertext  text,
  options            jsonb NOT NULL DEFAULT '{}',
  interval_minutes   integer NOT NULL DEFAULT 1440 CHECK (interval_minutes BETWEEN 15 AND 10080),
  enabled            boolean NOT NULL DEFAULT true,
  next_run_at        timestamptz NOT NULL DEFAULT now(),
  last_run_at        timestamptz,
  last_status        text NOT NULL DEFAULT 'never' CHECK (last_status IN ('never', 'running', 'succeeded', 'failed')),
  last_message       text,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  UNIQUE (customer_id, name)
);
CREATE INDEX connector_due_idx ON synecc.connector (next_run_at) WHERE enabled;

ALTER TABLE synecc.connector ENABLE ROW LEVEL SECURITY;
CREATE POLICY connector_read ON synecc.connector FOR SELECT TO synecc_app
  USING ((SELECT synecc.is_platform_admin()) OR customer_id = ANY ((SELECT synecc.visible_customers())::uuid[]));
CREATE POLICY connector_admin_ins ON synecc.connector FOR INSERT TO synecc_app WITH CHECK ((SELECT synecc.is_platform_admin()));
CREATE POLICY connector_admin_upd ON synecc.connector FOR UPDATE TO synecc_app USING ((SELECT synecc.is_platform_admin())) WITH CHECK ((SELECT synecc.is_platform_admin()));
CREATE POLICY connector_admin_del ON synecc.connector FOR DELETE TO synecc_app USING ((SELECT synecc.is_platform_admin()));

-- Column privileges: the ciphertext is write-only for the application role.
GRANT SELECT (id, customer_id, name, kind, base_url, username, options, interval_minutes, enabled, next_run_at, last_run_at, last_status, last_message, created_at, updated_at)
  ON synecc.connector TO synecc_app;
GRANT INSERT (customer_id, name, kind, base_url, username, secret_ciphertext, options, interval_minutes, enabled) ON synecc.connector TO synecc_app;
GRANT UPDATE (name, kind, base_url, username, secret_ciphertext, options, interval_minutes, enabled, next_run_at, updated_at) ON synecc.connector TO synecc_app;
GRANT DELETE ON synecc.connector TO synecc_app;

-- "Test connection" in the API needs the secret once, for administrators only.
CREATE FUNCTION synecc.connector_secret(p_connector uuid) RETURNS text
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = synecc, pg_temp AS $$
DECLARE v text;
BEGIN
  IF NOT synecc.is_platform_admin() THEN RAISE EXCEPTION 'administrators only' USING ERRCODE = '42501'; END IF;
  SELECT secret_ciphertext INTO v FROM synecc.connector WHERE id = p_connector;
  RETURN v;
END $$;
GRANT EXECUTE ON FUNCTION synecc.connector_secret(uuid) TO synecc_app;

-- Audit every change, but never copy the (encrypted) secret into the audit trail; record only that it changed.
CREATE FUNCTION synecc.audit_connector() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = synecc, pg_temp AS $$
DECLARE
  v_old jsonb := CASE WHEN TG_OP IN ('UPDATE', 'DELETE') THEN to_jsonb(OLD) END;
  v_new jsonb := CASE WHEN TG_OP IN ('INSERT', 'UPDATE') THEN to_jsonb(NEW) END;
  v_changed boolean := (v_old ->> 'secret_ciphertext') IS DISTINCT FROM (v_new ->> 'secret_ciphertext');
BEGIN
  IF v_new IS NOT NULL THEN v_new := (v_new - 'secret_ciphertext') || jsonb_build_object('secret_changed', v_changed); END IF;
  IF v_old IS NOT NULL THEN v_old := v_old - 'secret_ciphertext'; END IF;
  INSERT INTO synecc.audit_event (actor_id, action, entity, entity_id, before, after)
  VALUES (synecc.current_person(), lower(TG_OP), TG_TABLE_NAME, coalesce(v_new, v_old) ->> 'id', v_old, v_new);
  RETURN NULL;
END $$;
CREATE TRIGGER connector_audit AFTER INSERT OR UPDATE OR DELETE ON synecc.connector FOR EACH ROW EXECUTE FUNCTION synecc.audit_connector();
