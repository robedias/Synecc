-- SyNECC 021: capacity forecast (catalogue M11.3, M12.3) from the daily utilisation history.
-- Linear trend (least squares) of addresses in use over the last p_days days, per subnet, site and the whole
-- customer; days until the customer's warning and critical thresholds at that pace. SECURITY INVOKER: the caller's
-- row-level security applies (utilisation_snapshot needs IPAM, or DHCP for ranges).

CREATE FUNCTION synecc.capacity_forecast(p_customer uuid, p_days integer DEFAULT 90)
RETURNS TABLE (object_type text, object_id uuid, label text, used bigint, size bigint, points integer, slope_per_day numeric,
               days_to_warn integer, days_to_full integer)
LANGUAGE sql STABLE SET search_path = synecc, pg_temp AS $$
  WITH c AS (SELECT util_warn, util_crit FROM synecc.customer WHERE id = p_customer),
  h AS (
    SELECT u.object_type, u.object_id, (array_agg(u.label ORDER BY u.day DESC))[1] AS label,
           (array_agg(u.used ORDER BY u.day DESC))[1] AS used, (array_agg(u.size ORDER BY u.day DESC))[1] AS size,
           count(*)::int AS points, regr_slope(u.used::numeric, (u.day - current_date)::numeric) AS slope
      FROM synecc.utilisation_snapshot u
     WHERE u.customer_id = p_customer AND u.day > current_date - p_days AND u.object_type IN ('subnet', 'site', 'customer')
     GROUP BY u.object_type, u.object_id)
  SELECT h.object_type, h.object_id, h.label, h.used, h.size, h.points, round(h.slope::numeric, 3),
         CASE WHEN h.slope > 0 AND h.size > 0 THEN greatest(0, ceil((h.size * c.util_warn / 100.0 - h.used) / h.slope))::int END,
         CASE WHEN h.slope > 0 AND h.size > 0 THEN greatest(0, ceil((h.size * c.util_crit / 100.0 - h.used) / h.slope))::int END
    FROM h CROSS JOIN c
   WHERE h.points >= 2
$$;
GRANT EXECUTE ON FUNCTION synecc.capacity_forecast(uuid, integer) TO synecc_app;
