-- SyNECC 009: row-level security that scales. Policies of 001-008 called can_read(customer_id, module) for every
-- row; on 100,000+ rows that made simple counts time out. The new policies compare customer_id with the list of
-- customers the person may read, computed ONCE per query (scalar sub-select = InitPlan). Same rules, same tests.

CREATE FUNCTION synecc.readable_customers(p_module synecc.module) RETURNS uuid[]
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = synecc, pg_temp AS $$
  SELECT coalesce(array_agg(DISTINCT g.customer_id), '{}')
    FROM synecc.access_grant g
   WHERE p_module = ANY (g.modules)
     AND g.valid_from <= now() AND (g.valid_to IS NULL OR g.valid_to > now())
     AND (g.subject_person_id = synecc.current_person()
          OR g.subject_team_id IN (SELECT tm.team_id FROM synecc.team_member tm WHERE tm.person_id = synecc.current_person()))
$$;

CREATE FUNCTION synecc.visible_customers() RETURNS uuid[]
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = synecc, pg_temp AS $$
  SELECT coalesce(array_agg(DISTINCT g.customer_id), '{}')
    FROM synecc.access_grant g
   WHERE g.valid_from <= now() AND (g.valid_to IS NULL OR g.valid_to > now())
     AND (g.subject_person_id = synecc.current_person()
          OR g.subject_team_id IN (SELECT tm.team_id FROM synecc.team_member tm WHERE tm.person_id = synecc.current_person()))
$$;
GRANT EXECUTE ON FUNCTION synecc.readable_customers(synecc.module), synecc.visible_customers() TO synecc_app;

DROP POLICY customer_read ON synecc.customer;
CREATE POLICY customer_read ON synecc.customer FOR SELECT TO synecc_app
  USING ((SELECT synecc.is_platform_admin()) OR id = ANY ((SELECT synecc.visible_customers())::uuid[]));

DROP POLICY ipam_subnet_read ON synecc.ipam_subnet;
CREATE POLICY ipam_subnet_read ON synecc.ipam_subnet FOR SELECT TO synecc_app
  USING (customer_id = ANY ((SELECT synecc.readable_customers('ipam'))::uuid[]));

DROP POLICY ipam_address_read ON synecc.ipam_address;
CREATE POLICY ipam_address_read ON synecc.ipam_address FOR SELECT TO synecc_app
  USING (customer_id = ANY ((SELECT synecc.readable_customers('ipam'))::uuid[]));

DROP POLICY ddi_range_read ON synecc.ddi_range;
CREATE POLICY ddi_range_read ON synecc.ddi_range FOR SELECT TO synecc_app
  USING ((kind <> 'ipam' AND customer_id = ANY ((SELECT synecc.readable_customers('dhcp'))::uuid[]))
      OR (kind = 'ipam' AND customer_id = ANY ((SELECT synecc.readable_customers('ipam'))::uuid[])));

DROP POLICY dns_zone_read ON synecc.dns_zone;
CREATE POLICY dns_zone_read ON synecc.dns_zone FOR SELECT TO synecc_app
  USING (customer_id = ANY ((SELECT synecc.readable_customers('dns'))::uuid[]));

DROP POLICY dns_record_read ON synecc.dns_record;
CREATE POLICY dns_record_read ON synecc.dns_record FOR SELECT TO synecc_app
  USING (customer_id = ANY ((SELECT synecc.readable_customers('dns'))::uuid[]));

DROP POLICY finding_read ON synecc.finding;
CREATE POLICY finding_read ON synecc.finding FOR SELECT TO synecc_app
  USING ((grant_module = 'ipam' AND customer_id = ANY ((SELECT synecc.readable_customers('ipam'))::uuid[]))
      OR (grant_module = 'dhcp' AND customer_id = ANY ((SELECT synecc.readable_customers('dhcp'))::uuid[]))
      OR (grant_module = 'dns' AND customer_id = ANY ((SELECT synecc.readable_customers('dns'))::uuid[])));

DROP POLICY import_run_read ON synecc.import_run;
CREATE POLICY import_run_read ON synecc.import_run FOR SELECT TO synecc_app
  USING ((SELECT synecc.is_platform_admin()) OR customer_id = ANY ((SELECT synecc.visible_customers())::uuid[]));
