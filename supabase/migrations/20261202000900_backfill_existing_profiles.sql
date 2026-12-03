BEGIN;

-- The signup trigger only runs for users created after it was installed.
-- Backfill older auth users without changing profiles that already exist.
INSERT INTO public.profiles (id, display_name, avatar_url)
SELECT
  auth_user.id,
  pg_catalog.left(
    pg_catalog.btrim(
      COALESCE(auth_user.raw_user_meta_data ->> 'display_name', '')
    ),
    80
  ),
  NULLIF(
    pg_catalog.btrim(auth_user.raw_user_meta_data ->> 'avatar_url'),
    ''
  )
FROM auth.users AS auth_user
ON CONFLICT (id) DO NOTHING;

COMMIT;
