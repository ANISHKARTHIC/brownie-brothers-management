-- Stop users from granting themselves roles. Run once in the Supabase SQL editor.
-- Before: any authenticated user could INSERT/UPDATE any profile row (incl. role = 'OWNER').
DROP POLICY IF EXISTS "Allow authenticated insert" ON profiles;
DROP POLICY IF EXISTS "Allow authenticated update" ON profiles;

CREATE POLICY "Insert own staff profile" ON profiles FOR INSERT TO authenticated
  WITH CHECK (id = auth.uid() AND role = 'STAFF');

CREATE POLICY "Update own profile" ON profiles FOR UPDATE TO authenticated
  USING (id = auth.uid()) WITH CHECK (id = auth.uid());

-- Block role changes by non-owners (service_role / SQL editor bypass: auth.uid() is null).
CREATE OR REPLACE FUNCTION prevent_role_escalation() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER AS $$
BEGIN
  IF NEW.role IS DISTINCT FROM OLD.role AND auth.uid() IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM profiles WHERE id = auth.uid() AND role = 'OWNER') THEN
    RAISE EXCEPTION 'Only an owner can change roles';
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS profiles_no_role_escalation ON profiles;
CREATE TRIGGER profiles_no_role_escalation BEFORE UPDATE ON profiles
  FOR EACH ROW EXECUTE FUNCTION prevent_role_escalation();
