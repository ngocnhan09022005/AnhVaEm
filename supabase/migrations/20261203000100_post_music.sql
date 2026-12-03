BEGIN;

ALTER TABLE public.posts
  ADD COLUMN IF NOT EXISTS music_provider text,
  ADD COLUMN IF NOT EXISTS music_id text;

ALTER TABLE public.posts
  DROP CONSTRAINT IF EXISTS posts_body_or_media_check,
  DROP CONSTRAINT IF EXISTS posts_music_metadata_check,
  DROP CONSTRAINT IF EXISTS posts_music_id_check;

ALTER TABLE public.posts
  ADD CONSTRAINT posts_body_or_media_check CHECK (
    char_length(btrim(body)) BETWEEN 1 AND 2000
    OR (
      (media_path IS NOT NULL OR music_id IS NOT NULL)
      AND char_length(btrim(body)) = 0
    )
  ),
  ADD CONSTRAINT posts_music_metadata_check CHECK (
    (music_provider IS NULL AND music_id IS NULL)
    OR (
      music_provider IN ('youtube', 'spotify')
      AND music_id IS NOT NULL
    )
  ),
  ADD CONSTRAINT posts_music_id_check CHECK (
    music_id IS NULL
    OR (
      music_provider = 'youtube'
      AND music_id ~ '^[A-Za-z0-9_-]{11}$'
    )
    OR (
      music_provider = 'spotify'
      AND music_id ~ '^[A-Za-z0-9]{22}$'
    )
  );

GRANT INSERT (
  id,
  author_id,
  body,
  media_path,
  media_type,
  music_provider,
  music_id
)
  ON public.posts TO authenticated;

COMMENT ON COLUMN public.posts.music_provider IS
  'External music platform for the optional post soundtrack.';
COMMENT ON COLUMN public.posts.music_id IS
  'Public YouTube video ID or Spotify track ID for the optional soundtrack.';

NOTIFY pgrst, 'reload schema';

COMMIT;
