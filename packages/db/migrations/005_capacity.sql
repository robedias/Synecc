-- SyNECC 005: capacity and data volume (catalogue M24).
-- Aggregated counts only (never row values). Each metric is returned only when the caller may read that module
-- for that company; platform administrators see every company and module, because counts are not customer data
-- content. Table sizes are administrators-only.

CREATE FUNCTION synecc.capacity_report()
RETURNS TABLE (customer_id uuid, code text, name text, status text, metrics jsonb)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = synecc, pg_temp AS $$
  WITH visible AS (
    SELECT c.id, c.code, c.name, c.status,
           synecc.is_platform_admin() AS admin,
           synecc.is_platform_admin() OR synecc.can_read(c.id, 'ipam') AS ipam,
           synecc.is_platform_admin() OR synecc.can_read(c.id, 'dhcp') AS dhcp,
           synecc.is_platform_admin() OR synecc.can_read(c.id, 'dns') AS dns
      FROM synecc.customer c
     WHERE synecc.is_platform_admin() OR synecc.can_see_customer(c.id)
  ),
  sn AS (SELECT s.customer_id, count(*) FILTER (WHERE kind = 'network' AND family(network) = 4) AS v4,
                count(*) FILTER (WHERE kind = 'network' AND family(network) = 6) AS v6,
                count(*) FILTER (WHERE kind = 'container') AS containers
           FROM synecc.ipam_subnet s GROUP BY s.customer_id),
  rg AS (SELECT r.customer_id, count(*) FILTER (WHERE kind = 'dhcp') AS dhcp, count(*) FILTER (WHERE kind = 'exclusion') AS exclusions,
                count(*) FILTER (WHERE kind IN ('reserved', 'ipam')) AS other
           FROM synecc.ddi_range r GROUP BY r.customer_id),
  ad AS (SELECT a.customer_id, count(*) AS total, count(*) FILTER (WHERE kind = 'reservation') AS reservations,
                count(*) FILTER (WHERE kind IN ('fixed', 'host')) AS fixed, count(DISTINCT mac) AS macs
           FROM synecc.ipam_address a GROUP BY a.customer_id),
  dr AS (SELECT d.customer_id, count(*) AS total, count(*) FILTER (WHERE type = 'A') AS a, count(*) FILTER (WHERE type = 'AAAA') AS aaaa,
                count(*) FILTER (WHERE type = 'PTR') AS ptr, count(*) FILTER (WHERE type = 'CNAME') AS cname,
                count(*) FILTER (WHERE type NOT IN ('A', 'AAAA', 'PTR', 'CNAME')) AS other
           FROM synecc.dns_record d GROUP BY d.customer_id),
  zn AS (SELECT z.customer_id, count(*) AS total, count(*) FILTER (WHERE kind = 'reverse') AS reverse FROM synecc.dns_zone z GROUP BY z.customer_id),
  ir AS (SELECT i.customer_id, count(DISTINCT source) AS sources, count(*) AS runs, max(finished_at) AS last_import FROM synecc.import_run i GROUP BY i.customer_id),
  pp AS (SELECT p.home_customer_id AS customer_id, count(*) AS people FROM synecc.person p WHERE p.home_customer_id IS NOT NULL GROUP BY 1),
  gr AS (SELECT g.customer_id, count(*) FILTER (WHERE g.valid_from <= now() AND (g.valid_to IS NULL OR g.valid_to > now())) AS active,
                count(*) FILTER (WHERE g.valid_to IS NOT NULL AND g.valid_to <= now()) AS expired
           FROM synecc.access_grant g GROUP BY g.customer_id)
  SELECT v.id, v.code, v.name, v.status, jsonb_strip_nulls(jsonb_build_object(
    'subnets_v4', CASE WHEN v.ipam THEN coalesce(sn.v4, 0) END,
    'subnets_v6', CASE WHEN v.ipam THEN coalesce(sn.v6, 0) END,
    'containers', CASE WHEN v.ipam THEN coalesce(sn.containers, 0) END,
    'addresses', CASE WHEN v.ipam THEN coalesce(ad.total, 0) END,
    'fixed_addresses', CASE WHEN v.ipam THEN coalesce(ad.fixed, 0) END,
    'reservations', CASE WHEN v.ipam THEN coalesce(ad.reservations, 0) END,
    'distinct_macs', CASE WHEN v.ipam THEN coalesce(ad.macs, 0) END,
    'dhcp_ranges', CASE WHEN v.dhcp THEN coalesce(rg.dhcp, 0) END,
    'dhcp_exclusions', CASE WHEN v.dhcp THEN coalesce(rg.exclusions, 0) END,
    'other_ranges', CASE WHEN v.ipam THEN coalesce(rg.other, 0) END,
    'dns_records', CASE WHEN v.dns THEN coalesce(dr.total, 0) END,
    'dns_a', CASE WHEN v.dns THEN coalesce(dr.a, 0) END,
    'dns_aaaa', CASE WHEN v.dns THEN coalesce(dr.aaaa, 0) END,
    'dns_ptr', CASE WHEN v.dns THEN coalesce(dr.ptr, 0) END,
    'dns_cname', CASE WHEN v.dns THEN coalesce(dr.cname, 0) END,
    'dns_other', CASE WHEN v.dns THEN coalesce(dr.other, 0) END,
    'zones', CASE WHEN v.dns THEN coalesce(zn.total, 0) END,
    'reverse_zones', CASE WHEN v.dns THEN coalesce(zn.reverse, 0) END,
    'sources', coalesce(ir.sources, 0),
    'import_runs', coalesce(ir.runs, 0),
    'last_import', ir.last_import,
    'people', CASE WHEN v.admin THEN coalesce(pp.people, 0) END,
    'grants_active', CASE WHEN v.admin THEN coalesce(gr.active, 0) END,
    'grants_expired', CASE WHEN v.admin THEN coalesce(gr.expired, 0) END
  ))
  FROM visible v
  LEFT JOIN sn ON sn.customer_id = v.id LEFT JOIN rg ON rg.customer_id = v.id LEFT JOIN ad ON ad.customer_id = v.id
  LEFT JOIN dr ON dr.customer_id = v.id LEFT JOIN zn ON zn.customer_id = v.id LEFT JOIN ir ON ir.customer_id = v.id
  LEFT JOIN pp ON pp.customer_id = v.id LEFT JOIN gr ON gr.customer_id = v.id
  ORDER BY v.name
$$;

-- Every table of the synecc schema with exact row count and size. Administrators only.
CREATE FUNCTION synecc.table_inventory()
RETURNS TABLE (table_name text, row_count bigint, total_bytes bigint, index_bytes bigint)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = synecc, pg_temp AS $$
DECLARE t record;
BEGIN
  IF NOT synecc.is_platform_admin() THEN RAISE EXCEPTION 'administrators only' USING ERRCODE = '42501'; END IF;
  FOR t IN SELECT c.relname, c.oid FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
            WHERE n.nspname = 'synecc' AND c.relkind = 'r' ORDER BY c.relname LOOP
    table_name := t.relname;
    EXECUTE format('SELECT count(*) FROM synecc.%I', t.relname) INTO row_count;
    total_bytes := pg_total_relation_size(t.oid);
    index_bytes := pg_indexes_size(t.oid);
    RETURN NEXT;
  END LOOP;
END $$;

GRANT EXECUTE ON FUNCTION synecc.capacity_report(), synecc.table_inventory() TO synecc_app;
