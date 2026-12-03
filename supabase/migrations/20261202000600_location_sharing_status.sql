-- This table contains only the sharing switch state, never coordinates.
-- Connected users can receive an immediate event when sharing is turned off;
-- coordinates remain protected by the locations table's stricter RLS policy.
CREATE TABLE public.location_shares (
  user_id uuid PRIMARY KEY REFERENCES auth.users (id) ON DELETE CASCADE,
  is_sharing boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TRIGGER location_shares_set_updated_at
  BEFORE UPDATE ON public.location_shares
  FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();

ALTER TABLE public.location_shares ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE public.location_shares FROM anon, authenticated;
GRANT SELECT ON public.location_shares TO authenticated;
GRANT INSERT (user_id, is_sharing) ON public.location_shares TO authenticated;
GRANT UPDATE (is_sharing) ON public.location_shares TO authenticated;
GRANT ALL PRIVILEGES ON TABLE public.location_shares TO service_role;

CREATE POLICY location_shares_read_owner_or_connection
  ON public.location_shares FOR SELECT TO authenticated
  USING (
    user_id = (SELECT auth.uid())
    OR private.are_users_connected((SELECT auth.uid()), user_id)
  );
CREATE POLICY location_shares_insert_self
  ON public.location_shares FOR INSERT TO authenticated
  WITH CHECK (user_id = (SELECT auth.uid()));
CREATE POLICY location_shares_update_self
  ON public.location_shares FOR UPDATE TO authenticated
  USING (user_id = (SELECT auth.uid()))
  WITH CHECK (user_id = (SELECT auth.uid()));

DO $migration$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'location_shares'
  ) THEN
    IF NOT EXISTS (
      SELECT 1
      FROM pg_catalog.pg_publication
      WHERE pubname = 'supabase_realtime'
    ) THEN
      RAISE EXCEPTION 'Supabase publication supabase_realtime does not exist';
    END IF;

    EXECUTE 'ALTER PUBLICATION supabase_realtime ADD TABLE public.location_shares';
  END IF;
END;
$migration$;
