-- Postgres Changes are delivered only for tables in this publication.
-- INSERT and UPDATE delivery still obeys the existing messages SELECT RLS policy.
DO $migration$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'messages'
  ) THEN
    IF NOT EXISTS (
      SELECT 1 FROM pg_catalog.pg_publication
      WHERE pubname = 'supabase_realtime'
    ) THEN
      RAISE EXCEPTION 'Supabase publication supabase_realtime does not exist';
    END IF;

    EXECUTE 'ALTER PUBLICATION supabase_realtime ADD TABLE public.messages';
  END IF;
END;
$migration$;
