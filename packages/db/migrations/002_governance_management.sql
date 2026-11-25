-- SyNECC 002: governance management (catalogue M03.1-M03.3) and append-only audit (M16.2).
-- Platform administrators manage customers, teams, people and grants through the API (role synecc_app).
-- Everyone else reads only what concerns them. Customer DDI data still needs a grant (see 001): being an
-- administrator does not open a customer's DNS, DHCP or IPAM.

ALTER TABLE synecc.customer
  ADD COLUMN code text UNIQUE CHECK (code ~ '^[A-Z0-9][A-Z0-9-]{1,15}$'),
  ADD COLUMN platforms text NOT NULL DEFAULT '',
  ADD COLUMN owner_team_id uuid REFERENCES synecc.team(id) ON DELETE SET NULL,
  ADD COLUMN updated_at timestamptz NOT NULL DEFAULT now();

ALTER TABLE synecc.person
  ADD COLUMN status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'disabled')),
  ADD COLUMN updated_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE synecc.person ALTER COLUMN time_zone SET DEFAULT 'Etc/GMT';

ALTER TABLE synecc.team
  ADD COLUMN description text NOT NULL DEFAULT '',
  ADD COLUMN status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
  ADD COLUMN updated_at timestamptz NOT NULL DEFAULT now();

-- ---------- Helpers (SECURITY DEFINER so policies do not recurse through RLS) ----------
CREATE FUNCTION synecc.is_platform_admin() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = synecc, pg_temp AS $$
  SELECT coalesce((SELECT p.is_platform_admin AND p.status = 'active' FROM synecc.person p WHERE p.id = synecc.current_person()), false)
$$;

CREATE FUNCTION synecc.my_teams() RETURNS uuid[]
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = synecc, pg_temp AS $$
  SELECT coalesce(array_agg(tm.team_id), '{}') FROM synecc.team_member tm WHERE tm.person_id = synecc.current_person()
$$;

-- Maps a verified identity-provider subject to a person, creating it on first sign-in.
-- A person pre-registered by an administrator (idp_subject 'pending:<email>') is linked on first sign-in,
-- but only when the identity provider says the email is verified.
CREATE FUNCTION synecc.ensure_person(p_subject text, p_email text, p_name text, p_email_verified boolean) RETURNS uuid
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = synecc, pg_temp AS $$
DECLARE
  v_id uuid;
  v_email text := lower(trim(p_email));
BEGIN
  IF p_subject IS NULL OR length(p_subject) = 0 OR p_subject LIKE 'pending:%' THEN
    RAISE EXCEPTION 'invalid subject' USING ERRCODE = '22023';
  END IF;
  SELECT id INTO v_id FROM synecc.person WHERE idp_subject = p_subject;
  IF v_id IS NOT NULL THEN RETURN v_id; END IF;
  IF p_email_verified THEN
    UPDATE synecc.person SET idp_subject = p_subject, updated_at = now()
     WHERE email = v_email AND idp_subject = 'pending:' || v_email
     RETURNING id INTO v_id;
    IF v_id IS NOT NULL THEN RETURN v_id; END IF;
  END IF;
  INSERT INTO synecc.person (idp_subject, email, display_name)
  VALUES (p_subject, CASE WHEN p_email_verified THEN v_email ELSE 'unverified+' || md5(p_subject) || '@invalid' END, coalesce(nullif(trim(p_name), ''), v_email))
  RETURNING id INTO v_id;
  RETURN v_id;
END $$;

-- Every signed-in person may change their own preferences (M02.5), and nothing else about themselves.
CREATE FUNCTION synecc.set_my_preferences(p_time_zone text, p_palette text) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = synecc, pg_temp AS $$
BEGIN
  IF synecc.current_person() IS NULL THEN RAISE EXCEPTION 'no person' USING ERRCODE = '42501'; END IF;
  IF p_time_zone IS NOT NULL AND NOT EXISTS (SELECT 1 FROM pg_timezone_names WHERE name = p_time_zone) THEN
    RAISE EXCEPTION 'unknown time zone' USING ERRCODE = '22023';
  END IF;
  IF p_palette IS NOT NULL AND p_palette !~ '^[a-z0-9-]{1,40}$' THEN RAISE EXCEPTION 'invalid palette' USING ERRCODE = '22023'; END IF;
  UPDATE synecc.person SET time_zone = coalesce(p_time_zone, time_zone), palette = coalesce(p_palette, palette), updated_at = now()
   WHERE id = synecc.current_person();
END $$;

-- ---------- Row-level security ----------
DROP POLICY customer_read ON synecc.customer;
CREATE POLICY customer_read ON synecc.customer FOR SELECT TO synecc_app
  USING (synecc.is_platform_admin() OR synecc.can_see_customer(id));
CREATE POLICY customer_admin_ins ON synecc.customer FOR INSERT TO synecc_app WITH CHECK (synecc.is_platform_admin());
CREATE POLICY customer_admin_upd ON synecc.customer FOR UPDATE TO synecc_app USING (synecc.is_platform_admin()) WITH CHECK (synecc.is_platform_admin());
CREATE POLICY customer_admin_del ON synecc.customer FOR DELETE TO synecc_app USING (synecc.is_platform_admin());

ALTER TABLE synecc.person ENABLE ROW LEVEL SECURITY;
CREATE POLICY person_read ON synecc.person FOR SELECT TO synecc_app
  USING (synecc.is_platform_admin() OR id = synecc.current_person());
-- Administrators pre-register people; the identity link is made at first sign-in (ensure_person), never typed in.
CREATE POLICY person_admin_ins ON synecc.person FOR INSERT TO synecc_app WITH CHECK (synecc.is_platform_admin() AND idp_subject = 'pending:' || email);
CREATE POLICY person_admin_upd ON synecc.person FOR UPDATE TO synecc_app USING (synecc.is_platform_admin()) WITH CHECK (synecc.is_platform_admin());
CREATE POLICY person_admin_del ON synecc.person FOR DELETE TO synecc_app USING (synecc.is_platform_admin() AND id <> synecc.current_person());

ALTER TABLE synecc.team ENABLE ROW LEVEL SECURITY;
CREATE POLICY team_read ON synecc.team FOR SELECT TO synecc_app
  USING (synecc.is_platform_admin() OR id = ANY (synecc.my_teams()));
CREATE POLICY team_admin_ins ON synecc.team FOR INSERT TO synecc_app WITH CHECK (synecc.is_platform_admin());
CREATE POLICY team_admin_upd ON synecc.team FOR UPDATE TO synecc_app USING (synecc.is_platform_admin()) WITH CHECK (synecc.is_platform_admin());
CREATE POLICY team_admin_del ON synecc.team FOR DELETE TO synecc_app USING (synecc.is_platform_admin());

ALTER TABLE synecc.team_member ENABLE ROW LEVEL SECURITY;
CREATE POLICY team_member_read ON synecc.team_member FOR SELECT TO synecc_app
  USING (synecc.is_platform_admin() OR person_id = synecc.current_person());
CREATE POLICY team_member_admin_ins ON synecc.team_member FOR INSERT TO synecc_app WITH CHECK (synecc.is_platform_admin());
CREATE POLICY team_member_admin_del ON synecc.team_member FOR DELETE TO synecc_app USING (synecc.is_platform_admin());

ALTER TABLE synecc.access_grant ENABLE ROW LEVEL SECURITY;
CREATE POLICY grant_read ON synecc.access_grant FOR SELECT TO synecc_app
  USING (synecc.is_platform_admin() OR subject_person_id = synecc.current_person() OR subject_team_id = ANY (synecc.my_teams()));
CREATE POLICY grant_admin_ins ON synecc.access_grant FOR INSERT TO synecc_app WITH CHECK (synecc.is_platform_admin());
CREATE POLICY grant_admin_upd ON synecc.access_grant FOR UPDATE TO synecc_app USING (synecc.is_platform_admin()) WITH CHECK (synecc.is_platform_admin());
CREATE POLICY grant_admin_del ON synecc.access_grant FOR DELETE TO synecc_app USING (synecc.is_platform_admin());

-- ---------- Append-only audit ----------
CREATE TABLE synecc.audit_event (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  at          timestamptz NOT NULL DEFAULT now(),
  actor_id    uuid,                      -- person behind the request (no FK: survives person deletion)
  action      text NOT NULL CHECK (action IN ('insert', 'update', 'delete')),
  entity      text NOT NULL,
  entity_id   text NOT NULL,
  before      jsonb,
  after       jsonb
);
CREATE INDEX audit_event_entity_idx ON synecc.audit_event (entity, entity_id);
CREATE INDEX audit_event_at_idx ON synecc.audit_event (at DESC);

CREATE FUNCTION synecc.audit_row() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = synecc, pg_temp AS $$
DECLARE
  v_old jsonb := CASE WHEN TG_OP IN ('UPDATE', 'DELETE') THEN to_jsonb(OLD) END;
  v_new jsonb := CASE WHEN TG_OP IN ('INSERT', 'UPDATE') THEN to_jsonb(NEW) END;
  v_id text := coalesce(v_new, v_old) ->> 'id';
BEGIN
  IF v_id IS NULL THEN  -- team_member has a composite key
    v_id := coalesce(v_new, v_old) ->> 'team_id' || ':' || (coalesce(v_new, v_old) ->> 'person_id');
  END IF;
  INSERT INTO synecc.audit_event (actor_id, action, entity, entity_id, before, after)
  VALUES (synecc.current_person(), lower(TG_OP), TG_TABLE_NAME, v_id, v_old, v_new);
  RETURN NULL;
END $$;

CREATE TRIGGER customer_audit AFTER INSERT OR UPDATE OR DELETE ON synecc.customer FOR EACH ROW EXECUTE FUNCTION synecc.audit_row();
CREATE TRIGGER person_audit AFTER INSERT OR UPDATE OR DELETE ON synecc.person FOR EACH ROW EXECUTE FUNCTION synecc.audit_row();
CREATE TRIGGER team_audit AFTER INSERT OR UPDATE OR DELETE ON synecc.team FOR EACH ROW EXECUTE FUNCTION synecc.audit_row();
CREATE TRIGGER team_member_audit AFTER INSERT OR DELETE ON synecc.team_member FOR EACH ROW EXECUTE FUNCTION synecc.audit_row();
CREATE TRIGGER access_grant_audit AFTER INSERT OR UPDATE OR DELETE ON synecc.access_grant FOR EACH ROW EXECUTE FUNCTION synecc.audit_row();

ALTER TABLE synecc.audit_event ENABLE ROW LEVEL SECURITY;
CREATE POLICY audit_read ON synecc.audit_event FOR SELECT TO synecc_app USING (synecc.is_platform_admin());

-- ---------- Privileges for the application role ----------
GRANT SELECT, INSERT, UPDATE, DELETE ON synecc.customer, synecc.team, synecc.access_grant TO synecc_app;
GRANT SELECT, INSERT, DELETE ON synecc.person TO synecc_app;
-- id, idp_subject and created_at stay server-managed: the subject is only ever set by ensure_person() at sign-in.
GRANT UPDATE (email, display_name, home_customer_id, is_platform_admin, time_zone, palette, status, updated_at) ON synecc.person TO synecc_app;
GRANT SELECT, INSERT, DELETE ON synecc.team_member TO synecc_app;
GRANT SELECT ON synecc.audit_event TO synecc_app;  -- no INSERT/UPDATE/DELETE: only the trigger writes, nobody edits
GRANT EXECUTE ON FUNCTION synecc.is_platform_admin(), synecc.my_teams(), synecc.ensure_person(text, text, text, boolean),
  synecc.set_my_preferences(text, text) TO synecc_app;
