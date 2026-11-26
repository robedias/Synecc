-- SyNECC 019: my profile (catalogue M02.2) and access review (M03.4).

-- ---------- Profile: default company and start screen ----------
ALTER TABLE synecc.person
  ADD COLUMN default_customer_id uuid REFERENCES synecc.customer(id) ON DELETE SET NULL,
  ADD COLUMN start_screen text CHECK (start_screen IS NULL OR start_screen ~ '^[a-z0-9-]{2,40}$');

-- The company must be one the person can see; the screen id is checked by the web app (unknown ids are ignored).
CREATE FUNCTION synecc.set_my_start(p_customer uuid, p_screen text) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = synecc, pg_temp AS $$
BEGIN
  IF synecc.current_person() IS NULL THEN RAISE EXCEPTION 'no person' USING ERRCODE = '42501'; END IF;
  IF p_customer IS NOT NULL AND NOT (synecc.is_platform_admin() OR p_customer = ANY (synecc.visible_customers())) THEN
    RAISE EXCEPTION 'customer not visible' USING ERRCODE = '42501';
  END IF;
  IF p_screen IS NOT NULL AND p_screen !~ '^[a-z0-9-]{2,40}$' THEN RAISE EXCEPTION 'invalid screen' USING ERRCODE = '22023'; END IF;
  UPDATE synecc.person SET default_customer_id = p_customer, start_screen = p_screen, updated_at = now() WHERE id = synecc.current_person();
END $$;
GRANT EXECUTE ON FUNCTION synecc.set_my_start(uuid, text) TO synecc_app;

-- ---------- Access review ----------
-- A platform administrator signs off that the access to one company was reviewed; reviews are due every 90 days.
CREATE TABLE synecc.access_review (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id uuid NOT NULL REFERENCES synecc.customer(id) ON DELETE CASCADE,
  reviewed_by uuid NOT NULL,
  reviewed_at timestamptz NOT NULL DEFAULT now(),
  grants      integer NOT NULL,
  revoked     integer NOT NULL DEFAULT 0,
  notes       text CHECK (notes IS NULL OR length(notes) <= 2000)
);
CREATE INDEX access_review_customer_idx ON synecc.access_review (customer_id, reviewed_at DESC);
ALTER TABLE synecc.access_review ENABLE ROW LEVEL SECURITY;
CREATE POLICY access_review_read ON synecc.access_review FOR SELECT TO synecc_app USING ((SELECT synecc.is_platform_admin()));
CREATE POLICY access_review_write ON synecc.access_review FOR INSERT TO synecc_app
  WITH CHECK ((SELECT synecc.is_platform_admin()) AND reviewed_by = synecc.current_person());
GRANT SELECT, INSERT ON synecc.access_review TO synecc_app;
CREATE TRIGGER access_review_audit AFTER INSERT OR UPDATE OR DELETE ON synecc.access_review FOR EACH ROW EXECUTE FUNCTION synecc.audit_row();

-- Last sign-in per person (from the sign-in audit events), for administrators reviewing access.
CREATE FUNCTION synecc.last_sign_ins() RETURNS TABLE (person_id uuid, last_sign_in timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = synecc, pg_temp AS $$
  SELECT e.actor_id, max(e.at) FROM synecc.audit_event e
   WHERE synecc.is_platform_admin() AND e.entity = 'session' AND e.action = 'sign_in' GROUP BY e.actor_id
$$;
GRANT EXECUTE ON FUNCTION synecc.last_sign_ins() TO synecc_app;
