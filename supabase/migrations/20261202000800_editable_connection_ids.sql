BEGIN;

-- Keep existing IDs and allow users to choose a memorable ID for invitations.
ALTER TABLE public.profiles
  DROP CONSTRAINT IF EXISTS profiles_invite_code_format,
  ADD CONSTRAINT profiles_invite_code_format
    CHECK (invite_code ~ '^[A-Z0-9]{6,20}$');

GRANT UPDATE (invite_code) ON public.profiles TO authenticated;

-- This function reveals only the account ID matching an exact invite ID.
CREATE OR REPLACE FUNCTION public.resolve_invite_code(p_code text)
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT profile.id
  FROM public.profiles AS profile
  WHERE (SELECT auth.uid()) IS NOT NULL
    AND upper(btrim(COALESCE(p_code, ''))) ~ '^[A-Z0-9]{6,20}$'
    AND profile.invite_code = upper(btrim(p_code))
    AND profile.id <> (SELECT auth.uid())
  LIMIT 1;
$function$;

REVOKE ALL ON FUNCTION public.resolve_invite_code(text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.resolve_invite_code(text)
  TO authenticated;

COMMIT;
