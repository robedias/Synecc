-- SyNECC 013: each address remembers its most specific subnet, computed by the import job together with subnet
-- usage. Per-request longest-prefix lookups for thousands of addresses were too slow (seconds).
ALTER TABLE synecc.ipam_address ADD COLUMN subnet_id uuid;
CREATE INDEX ipam_address_subnet_idx ON synecc.ipam_address (subnet_id);

CREATE OR REPLACE FUNCTION synecc.refresh_subnet_usage(p_customer uuid) RETURNS integer
LANGUAGE plpgsql VOLATILE SET search_path = synecc, pg_temp AS $$
DECLARE n integer;
BEGIN
  UPDATE synecc.ipam_address a SET subnet_id = m.sid
    FROM (SELECT DISTINCT ON (x.id) x.id AS aid, s.id AS sid
            FROM synecc.ipam_subnet s
            JOIN synecc.ipam_address x ON x.customer_id = s.customer_id AND x.ip << s.network
           WHERE s.customer_id = p_customer AND s.kind = 'network'
           ORDER BY x.id, masklen(s.network) DESC) m
   WHERE a.id = m.aid AND a.subnet_id IS DISTINCT FROM m.sid;
  UPDATE synecc.ipam_address a SET subnet_id = NULL
   WHERE a.customer_id = p_customer AND a.subnet_id IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM synecc.ipam_subnet s WHERE s.id = a.subnet_id);

  WITH counts AS (
    SELECT s.id, count(DISTINCT a.ip)::int AS used
      FROM synecc.ipam_subnet s
      LEFT JOIN synecc.ipam_address a ON a.customer_id = s.customer_id AND a.ip << s.network
     WHERE s.customer_id = p_customer
     GROUP BY s.id
  )
  UPDATE synecc.ipam_subnet s SET used_addresses = c.used, usage_refreshed_at = now() FROM counts c WHERE c.id = s.id;
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END $$;
REVOKE ALL ON FUNCTION synecc.refresh_subnet_usage(uuid) FROM PUBLIC;
