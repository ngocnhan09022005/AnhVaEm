  BEGIN;

  ALTER TABLE public.profiles
    ADD COLUMN bio text NOT NULL DEFAULT ''
      CHECK (char_length(bio) <= 280),
    ADD COLUMN avatar_path text
      CHECK (
        avatar_path IS NULL
        OR split_part(avatar_path, '/', 1) = id::text
      ),
    ADD COLUMN level integer NOT NULL DEFAULT 1 CHECK (level >= 1),
    ADD COLUMN xp integer NOT NULL DEFAULT 0 CHECK (xp >= 0);

  -- The client may update profile details and its avatar path, but level and XP
  -- remain server-controlled values.
  GRANT UPDATE (display_name, bio, avatar_path)
    ON public.profiles TO authenticated;

  COMMENT ON COLUMN public.profiles.avatar_path IS
    'Private Storage object path in the avatars bucket.';

  -- Keep avatar files private, accept only compressed web images, and cap each
  -- object at 2 MiB even if the browser-side check is bypassed.
  INSERT INTO storage.buckets (
    id,
    name,
    public,
    file_size_limit,
    allowed_mime_types
  )
  VALUES (
    'avatars',
    'avatars',
    false,
    2097152,
    ARRAY['image/webp', 'image/jpeg']::text[]
  )
  ON CONFLICT (id) DO UPDATE
  SET
    name = EXCLUDED.name,
    public = false,
    file_size_limit = EXCLUDED.file_size_limit,
    allowed_mime_types = EXCLUDED.allowed_mime_types;

  DROP POLICY IF EXISTS avatars_read_owner_or_connection ON storage.objects;
  CREATE POLICY avatars_read_owner_or_connection
    ON storage.objects FOR SELECT TO authenticated
    USING (
      bucket_id = 'avatars'
      AND (
        (storage.foldername(name))[1] = (SELECT auth.uid())::text
        OR CASE
          WHEN (storage.foldername(name))[1]
            ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
          THEN private.are_users_connected(
            (SELECT auth.uid()),
            ((storage.foldername(name))[1])::uuid
          )
          ELSE false
        END
      )
    );

  DROP POLICY IF EXISTS avatars_upload_to_own_folder ON storage.objects;
  CREATE POLICY avatars_upload_to_own_folder
    ON storage.objects FOR INSERT TO authenticated
    WITH CHECK (
      bucket_id = 'avatars'
      AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
    );

  DROP POLICY IF EXISTS avatars_delete_from_own_folder ON storage.objects;
  CREATE POLICY avatars_delete_from_own_folder
    ON storage.objects FOR DELETE TO authenticated
    USING (
      bucket_id = 'avatars'
      AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
    );

  COMMIT;
