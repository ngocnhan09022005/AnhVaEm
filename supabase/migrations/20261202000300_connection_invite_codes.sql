BEGIN;

ALTER TABLE public.profiles
  ADD COLUMN invite_code text;

UPDATE public.profiles
SET invite_code = pg_catalog.upper(
  pg_catalog.substr(
    pg_catalog.replace(pg_catalog.gen_random_uuid()::text, '-', ''),
    1,
    12
  )
)
WHERE invite_code IS NULL;

ALTER TABLE public.profiles
  ALTER COLUMN invite_code SET DEFAULT pg_catalog.upper(
    pg_catalog.substr(
      pg_catalog.replace(pg_catalog.gen_random_uuid()::text, '-', ''),
      1,
      12
    )
  ),
  ALTER COLUMN invite_code SET NOT NULL,
  ADD CONSTRAINT profiles_invite_code_format
    CHECK (invite_code ~ '^[A-F0-9]{12}$'),
  ADD CONSTRAINT profiles_invite_code_unique UNIQUE (invite_code);

-- Resolve only an exact, authenticated invite-code lookup. The function returns
-- just the target user ID and never exposes a profile search/listing endpoint.
CREATE FUNCTION public.resolve_invite_code(p_code text)
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT profile.id
  FROM public.profiles AS profile
  WHERE (SELECT auth.uid()) IS NOT NULL
    AND upper(btrim(COALESCE(p_code, ''))) ~ '^[A-F0-9]{12}$'
    AND profile.invite_code = upper(btrim(p_code))
    AND profile.id <> (SELECT auth.uid())
  LIMIT 1;
$function$;

REVOKE ALL ON FUNCTION public.resolve_invite_code(text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.resolve_invite_code(text)
  TO authenticated;

COMMIT;
