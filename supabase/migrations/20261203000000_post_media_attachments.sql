BEGIN;

ALTER TABLE public.posts
  ADD COLUMN IF NOT EXISTS media_path text,
  ADD COLUMN IF NOT EXISTS media_type text;

ALTER TABLE public.posts
  DROP CONSTRAINT IF EXISTS posts_body_check;
ALTER TABLE public.posts
  DROP CONSTRAINT IF EXISTS posts_body_or_media_check,
  DROP CONSTRAINT IF EXISTS posts_media_metadata_check,
  DROP CONSTRAINT IF EXISTS posts_media_owner_path_check;

ALTER TABLE public.posts
  ADD CONSTRAINT posts_body_or_media_check CHECK (
    char_length(btrim(body)) BETWEEN 1 AND 2000
    OR (
      media_path IS NOT NULL
      AND char_length(btrim(body)) = 0
    )
  ),
  ADD CONSTRAINT posts_media_metadata_check CHECK (
    (media_path IS NULL AND media_type IS NULL)
    OR (
      media_path IS NOT NULL
      AND media_type IN ('image', 'video', 'audio')
    )
  ),
  ADD CONSTRAINT posts_media_owner_path_check CHECK (
    media_path IS NULL
    OR (
      char_length(media_path) BETWEEN 1 AND 512
      AND split_part(media_path, '/', 1) = author_id::text
    )
  );

GRANT INSERT (id, author_id, body, media_path, media_type)
  ON public.posts TO authenticated;

INSERT INTO storage.buckets (
  id,
  name,
  public,
  file_size_limit,
  allowed_mime_types
)
VALUES (
  'post-media',
  'post-media',
  false,
  52428800,
  ARRAY[
    'image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif',
    'video/mp4', 'video/webm', 'video/quicktime', 'video/ogg',
    'audio/mpeg', 'audio/mp4', 'audio/aac', 'audio/wav', 'audio/x-wav',
    'audio/ogg', 'audio/webm', 'audio/3gpp', 'audio/flac', 'audio/x-m4a'
  ]::text[]
)
ON CONFLICT (id) DO UPDATE
SET
  name = EXCLUDED.name,
  public = false,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS post_media_read_owner_or_connection
  ON storage.objects;
CREATE POLICY post_media_read_owner_or_connection
  ON storage.objects FOR SELECT TO authenticated
  USING (
    bucket_id = 'post-media'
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

DROP POLICY IF EXISTS post_media_upload_to_own_folder
  ON storage.objects;
CREATE POLICY post_media_upload_to_own_folder
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'post-media'
    AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
  );

DROP POLICY IF EXISTS post_media_delete_from_own_folder
  ON storage.objects;
CREATE POLICY post_media_delete_from_own_folder
  ON storage.objects FOR DELETE TO authenticated
  USING (
    bucket_id = 'post-media'
    AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
  );

COMMENT ON COLUMN public.posts.media_path IS
  'Private Storage object path for an optional post attachment.';
COMMENT ON COLUMN public.posts.media_type IS
  'Attachment kind: image, video, or audio.';

NOTIFY pgrst, 'reload schema';

COMMIT;
