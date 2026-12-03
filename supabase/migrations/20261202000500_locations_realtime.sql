-- Live location updates use Postgres Changes. Delivery is still limited by
-- locations_read_owner_or_shared_connection and the table's SELECT grants.
DO $migration$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'locations'
  ) THEN
    IF NOT EXISTS (
      SELECT 1
      FROM pg_catalog.pg_publication
      WHERE pubname = 'supabase_realtime'
    ) THEN
      RAISE EXCEPTION 'Supabase publication supabase_realtime does not exist';
    END IF;

    EXECUTE 'ALTER PUBLICATION supabase_realtime ADD TABLE public.locations';
  END IF;
END;
$migration$;
