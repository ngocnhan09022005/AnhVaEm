BEGIN;

CREATE TABLE public.posts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  author_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  body text NOT NULL CHECK (char_length(btrim(body)) BETWEEN 1 AND 2000),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX posts_author_created_idx
  ON public.posts (author_id, created_at DESC);

CREATE TABLE public.stories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  body text NOT NULL CHECK (char_length(btrim(body)) BETWEEN 1 AND 300),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '24 hours'),
  CONSTRAINT stories_expiry_window CHECK (
    expires_at > created_at
    AND expires_at <= created_at + interval '24 hours'
  )
);

CREATE INDEX stories_user_expiry_idx
  ON public.stories (user_id, expires_at DESC);

CREATE TABLE public.post_comments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id uuid NOT NULL REFERENCES public.posts (id) ON DELETE CASCADE,
  author_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  body text NOT NULL CHECK (char_length(btrim(body)) BETWEEN 1 AND 500),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX post_comments_post_created_idx
  ON public.post_comments (post_id, created_at ASC);

CREATE TABLE public.post_likes (
  post_id uuid NOT NULL REFERENCES public.posts (id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (post_id, user_id)
);

ALTER TABLE public.messages
  ADD COLUMN shared_post_id uuid REFERENCES public.posts (id) ON DELETE SET NULL;

ALTER TABLE public.posts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.post_comments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.post_likes ENABLE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES ON TABLE
  public.posts,
  public.stories,
  public.post_comments,
  public.post_likes
FROM anon, authenticated;

GRANT USAGE ON SCHEMA public TO authenticated;
GRANT SELECT, DELETE ON public.posts TO authenticated;
GRANT INSERT (author_id, body) ON public.posts TO authenticated;
GRANT SELECT, DELETE ON public.stories TO authenticated;
GRANT INSERT (user_id, body) ON public.stories TO authenticated;
GRANT SELECT, DELETE ON public.post_comments TO authenticated;
GRANT INSERT (post_id, author_id, body)
  ON public.post_comments TO authenticated;
GRANT SELECT, DELETE ON public.post_likes TO authenticated;
GRANT INSERT (post_id, user_id) ON public.post_likes TO authenticated;
GRANT INSERT (shared_post_id) ON public.messages TO authenticated;

GRANT ALL PRIVILEGES ON TABLE
  public.posts,
  public.stories,
  public.post_comments,
  public.post_likes
TO service_role;

CREATE POLICY posts_read_self_or_connection
  ON public.posts FOR SELECT TO authenticated
  USING (
    author_id = (SELECT auth.uid())
    OR private.are_users_connected((SELECT auth.uid()), author_id)
  );
CREATE POLICY posts_create_self
  ON public.posts FOR INSERT TO authenticated
  WITH CHECK (author_id = (SELECT auth.uid()));
CREATE POLICY posts_delete_self
  ON public.posts FOR DELETE TO authenticated
  USING (author_id = (SELECT auth.uid()));

CREATE POLICY stories_read_active_self_or_connection
  ON public.stories FOR SELECT TO authenticated
  USING (
    expires_at > pg_catalog.now()
    AND (
      user_id = (SELECT auth.uid())
      OR private.are_users_connected((SELECT auth.uid()), user_id)
    )
  );
CREATE POLICY stories_create_self
  ON public.stories FOR INSERT TO authenticated
  WITH CHECK (
    user_id = (SELECT auth.uid())
    AND expires_at > pg_catalog.now()
    AND expires_at <= pg_catalog.now() + interval '24 hours'
  );
CREATE POLICY stories_delete_self
  ON public.stories FOR DELETE TO authenticated
  USING (user_id = (SELECT auth.uid()));

CREATE POLICY post_comments_read_visible_posts
  ON public.post_comments FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.posts AS post
      WHERE post.id = post_comments.post_id
    )
  );
CREATE POLICY post_comments_create_visible_posts
  ON public.post_comments FOR INSERT TO authenticated
  WITH CHECK (
    author_id = (SELECT auth.uid())
    AND EXISTS (
      SELECT 1
      FROM public.posts AS post
      WHERE post.id = post_comments.post_id
    )
  );
CREATE POLICY post_comments_delete_self
  ON public.post_comments FOR DELETE TO authenticated
  USING (author_id = (SELECT auth.uid()));

CREATE POLICY post_likes_read_visible_posts
  ON public.post_likes FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.posts AS post
      WHERE post.id = post_likes.post_id
    )
  );
CREATE POLICY post_likes_create_visible_posts
  ON public.post_likes FOR INSERT TO authenticated
  WITH CHECK (
    user_id = (SELECT auth.uid())
    AND EXISTS (
      SELECT 1
      FROM public.posts AS post
      WHERE post.id = post_likes.post_id
    )
  );
CREATE POLICY post_likes_delete_self
  ON public.post_likes FOR DELETE TO authenticated
  USING (user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS messages_send_to_accepted_connection ON public.messages;
CREATE POLICY messages_send_to_accepted_connection
  ON public.messages FOR INSERT TO authenticated
  WITH CHECK (
    sender_id = (SELECT auth.uid())
    AND private.are_users_connected((SELECT auth.uid()), recipient_id)
    AND (
      shared_post_id IS NULL
      OR EXISTS (
        SELECT 1
        FROM public.posts AS post
        WHERE post.id = messages.shared_post_id
      )
    )
  );

DO $migration$
DECLARE
  v_table text;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_publication
    WHERE pubname = 'supabase_realtime'
  ) THEN
    RAISE EXCEPTION 'Supabase publication supabase_realtime does not exist';
  END IF;

  FOREACH v_table IN ARRAY ARRAY[
    'posts', 'stories', 'post_comments', 'post_likes'
  ] LOOP
    IF NOT EXISTS (
      SELECT 1
      FROM pg_catalog.pg_publication_tables
      WHERE pubname = 'supabase_realtime'
        AND schemaname = 'public'
        AND tablename = v_table
    ) THEN
      EXECUTE pg_catalog.format(
        'ALTER PUBLICATION supabase_realtime ADD TABLE public.%I',
        v_table
      );
    END IF;
  END LOOP;
END;
$migration$;

COMMIT;
