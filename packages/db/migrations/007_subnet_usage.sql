-- SyNECC 007: stored subnet usage. Counting addresses per subnet on every request took seconds for large
-- customers, so the import job refreshes it once per load (all sources of the customer, because addresses from
-- one platform fill subnets defined in another).

ALTER TABLE synecc.ipam_subnet ADD COLUMN used_addresses integer, ADD COLUMN usage_refreshed_at timestamptz;

CREATE FUNCTION synecc.refresh_subnet_usage(p_customer uuid) RETURNS integer
LANGUAGE sql VOLATILE SET search_path = synecc, pg_temp AS $$
  WITH counts AS (
    SELECT s.id, count(DISTINCT a.ip)::int AS used
      FROM synecc.ipam_subnet s
      LEFT JOIN synecc.ipam_address a ON a.customer_id = s.customer_id AND a.ip << s.network
     WHERE s.customer_id = p_customer
     GROUP BY s.id
  ), upd AS (
    UPDATE synecc.ipam_subnet s SET used_addresses = c.used, usage_refreshed_at = now()
      FROM counts c WHERE c.id = s.id RETURNING 1
  )
  SELECT count(*)::int FROM upd
$$;

-- Read the stored value from now on.
CREATE OR REPLACE FUNCTION synecc.subnet_utilisation(p_customer uuid)
RETURNS TABLE (subnet_id uuid, used bigint, usable numeric)
LANGUAGE sql STABLE SET search_path = synecc, pg_temp AS $$
  SELECT s.id, s.used_addresses::bigint,
         CASE WHEN family(s.network) = 4 AND masklen(s.network) <= 30 THEN 2 ^ (32 - masklen(s.network)) - 2
              WHEN family(s.network) = 4 THEN 2 ^ (32 - masklen(s.network))
              ELSE NULL END
    FROM synecc.ipam_subnet s WHERE s.customer_id = p_customer
$$;
-- Only the import job (owner) refreshes usage; the application role never writes inventory.
REVOKE ALL ON FUNCTION synecc.refresh_subnet_usage(uuid) FROM PUBLIC;

-- Hygiene reads the stored usage too (same checks as 006, utilisation block without per-request counting).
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

  -- Utilisation of IPv4 networks: full (>= 90%) and unused (no address at all).
  RETURN QUERY
  WITH u AS (
    SELECT s.id, s.network, s.name, s.source, masklen(s.network) AS len,
           s.used_addresses AS used
      FROM synecc.ipam_subnet s
     WHERE s.customer_id = p_customer AND s.kind = 'network' AND family(s.network) = 4 AND masklen(s.network) BETWEEN 8 AND 30 AND s.used_addresses IS NOT NULL
  )
  SELECT CASE WHEN u.used = 0 THEN 'SUBNET_UNUSED' ELSE 'SUBNET_FULL' END,
         CASE WHEN u.used = 0 THEN 'info' ELSE 'warning' END,
         CASE WHEN u.used = 0 THEN 'M05.5' ELSE 'M05.1' END, 'subnet', u.id, u.network::text,
         CASE WHEN u.used = 0 THEN 'No address in use: candidate for reclamation' || coalesce(' (' || u.name || ')', '')
              ELSE u.used || ' of ' || (2 ^ (32 - u.len) - 2)::bigint || ' usable addresses in use (' || round(100.0 * u.used / (2 ^ (32 - u.len) - 2)) || '%)' END,
         ARRAY[u.source]
    FROM u WHERE u.used = 0 OR u.used >= 0.9 * (2 ^ (32 - u.len) - 2);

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
    JOIN synecc.ddi_range r2 ON r2.customer_id = r1.customer_id AND r2.source = r1.source AND r2.kind = 'dhcp' AND r1.id < r2.id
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

