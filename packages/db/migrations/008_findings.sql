-- SyNECC 008: stored findings. The import job runs the hygiene checks once per load (all sources of the
-- customer) and stores the result, so screens and dashboards read findings instantly. RLS per customer and module:
-- subnet/address findings need 'ipam', range findings 'dhcp', record/zone findings 'dns'.

CREATE TABLE synecc.finding (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id   uuid NOT NULL REFERENCES synecc.customer(id) ON DELETE CASCADE,
  code          text NOT NULL,
  severity      text NOT NULL CHECK (severity IN ('critical', 'warning', 'info')),
  catalog_ref   text NOT NULL,                 -- catalogue submodule that owns the check, for example M05.4
  grant_module  synecc.module NOT NULL,        -- module a person needs to see the finding
  object_type   text NOT NULL CHECK (object_type IN ('subnet', 'address', 'range', 'record', 'zone')),
  object_id     uuid,
  subject       text NOT NULL,
  detail        text NOT NULL,
  sources       text[] NOT NULL DEFAULT '{}',
  detected_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX finding_customer_idx ON synecc.finding (customer_id, code);
CREATE INDEX finding_object_idx ON synecc.finding (customer_id, object_id);

ALTER TABLE synecc.finding ENABLE ROW LEVEL SECURITY;
CREATE POLICY finding_read ON synecc.finding FOR SELECT TO synecc_app USING (synecc.can_read(customer_id, grant_module));
GRANT SELECT ON synecc.finding TO synecc_app;

-- Run by the import job with the owner connection (sees every row); never granted to the application role.
CREATE FUNCTION synecc.refresh_findings(p_customer uuid) RETURNS integer
LANGUAGE sql VOLATILE SET search_path = synecc, pg_temp AS $$
  WITH del AS (DELETE FROM synecc.finding WHERE customer_id = p_customer RETURNING 1),
  ins AS (
    INSERT INTO synecc.finding (customer_id, code, severity, catalog_ref, grant_module, object_type, object_id, subject, detail, sources)
    SELECT p_customer, h.code, h.severity, h.module,
           CASE h.object_type WHEN 'range' THEN 'dhcp'::synecc.module WHEN 'record' THEN 'dns'::synecc.module WHEN 'zone' THEN 'dns'::synecc.module ELSE 'ipam'::synecc.module END,
           h.object_type, h.object_id, h.subject, h.detail, h.sources
      FROM synecc.hygiene_findings(p_customer) h
    RETURNING 1)
  SELECT (SELECT count(*) FROM ins)::int + 0 * (SELECT count(*) FROM del)::int
$$;
REVOKE ALL ON FUNCTION synecc.refresh_findings(uuid) FROM PUBLIC;
