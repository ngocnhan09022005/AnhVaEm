BEGIN;

-- Admin membership is separate from user-editable profile/Auth metadata.
CREATE TABLE IF NOT EXISTS private.admin_users (
  user_id uuid PRIMARY KEY REFERENCES auth.users (id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES auth.users (id) ON DELETE SET NULL
);
REVOKE ALL ON TABLE private.admin_users FROM PUBLIC, anon, authenticated;

-- Bootstrap the first administrator manually in SQL Editor after this
-- migration. Replace the email with the owner's login email:
-- INSERT INTO private.admin_users (user_id)
-- SELECT id FROM auth.users WHERE email = 'owner@example.com'
-- ON CONFLICT (user_id) DO NOTHING;

CREATE OR REPLACE FUNCTION private.is_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT EXISTS (
    SELECT 1
    FROM private.admin_users AS admin_user
    WHERE admin_user.user_id = (SELECT auth.uid())
  );
$function$;
REVOKE ALL ON FUNCTION private.is_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.is_admin() TO authenticated;

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS is_blocked boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS blocked_at timestamptz,
  ADD COLUMN IF NOT EXISTS blocked_by uuid REFERENCES auth.users (id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS block_reason text;

-- Keep moderation metadata out of the profile API while preserving the fields
-- used by the app's profile, connection, and avatar screens.
REVOKE SELECT ON public.profiles FROM authenticated;
GRANT SELECT (
  id, display_name, avatar_url, created_at, updated_at, bio, avatar_path,
  level, xp, equipped_frame, equipped_accessory, invite_code
) ON public.profiles TO authenticated;

ALTER TABLE public.posts
  ADD COLUMN IF NOT EXISTS is_hidden boolean NOT NULL DEFAULT false;

ALTER TABLE public.missions
  ADD COLUMN IF NOT EXISTS claim_rule text NOT NULL DEFAULT 'admin_grant'
    CHECK (claim_rule IN (
      'daily_chat', 'share_location', 'update_bio', 'admin_grant'
    ));

UPDATE public.missions
SET claim_rule = code
WHERE code IN ('daily_chat', 'share_location', 'update_bio');

CREATE TABLE IF NOT EXISTS public.user_activity (
  user_id uuid PRIMARY KEY REFERENCES auth.users (id) ON DELETE CASCADE,
  total_active_seconds bigint NOT NULL DEFAULT 0 CHECK (total_active_seconds >= 0),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.user_activity ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE public.user_activity FROM anon, authenticated;
GRANT ALL PRIVILEGES ON TABLE public.user_activity TO service_role;

CREATE TABLE IF NOT EXISTS public.post_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id uuid REFERENCES public.posts (id) ON DELETE SET NULL,
  reporter_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  post_author_id uuid,
  post_author_name text NOT NULL DEFAULT 'Thành viên',
  post_body text NOT NULL DEFAULT '',
  reason text NOT NULL CHECK (
    reason IN ('spam', 'harassment', 'inappropriate', 'misinformation', 'other')
  ),
  details text NOT NULL DEFAULT '' CHECK (char_length(details) <= 1000),
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'resolved', 'dismissed')),
  resolution_action text CHECK (resolution_action IN ('hide', 'dismiss', 'restore')),
  resolution_note text NOT NULL DEFAULT '',
  resolved_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  resolved_at timestamptz
);
ALTER TABLE public.post_reports
  DROP CONSTRAINT IF EXISTS post_reports_resolution_action_check,
  ADD CONSTRAINT post_reports_resolution_action_check
    CHECK (resolution_action IN ('hide', 'dismiss', 'restore'));
CREATE UNIQUE INDEX IF NOT EXISTS post_reports_reporter_post_idx
  ON public.post_reports (reporter_id, post_id)
  WHERE post_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS post_reports_pending_created_idx
  ON public.post_reports (created_at DESC)
  WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS user_activity_last_seen_idx
  ON public.user_activity (last_seen_at DESC);
CREATE INDEX IF NOT EXISTS post_likes_user_id_idx
  ON public.post_likes (user_id, post_id);
CREATE INDEX IF NOT EXISTS messages_shared_post_id_idx
  ON public.messages (shared_post_id)
  WHERE shared_post_id IS NOT NULL;

ALTER TABLE public.post_reports ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE public.post_reports FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.post_reports TO authenticated;
GRANT ALL PRIVILEGES ON TABLE public.post_reports TO service_role;

CREATE TABLE IF NOT EXISTS public.admin_audit_log (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor_id uuid,
  target_user_id uuid,
  action text NOT NULL,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.admin_audit_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE public.admin_audit_log FROM anon, authenticated;
GRANT ALL PRIVILEGES ON TABLE public.admin_audit_log TO service_role;

CREATE OR REPLACE FUNCTION private.is_user_blocked()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT COALESCE((
    SELECT profile.is_blocked
    FROM public.profiles AS profile
    WHERE profile.id = (SELECT auth.uid())
  ), false);
$function$;
REVOKE ALL ON FUNCTION private.is_user_blocked() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.is_user_blocked() TO authenticated;

-- Restrictive policies stop blocked accounts from using existing APIs while
-- leaving privileged admin RPCs available to moderators.
DO $migration$
DECLARE
  v_table text;
BEGIN
  FOREACH v_table IN ARRAY ARRAY[
    'public.profiles', 'public.connections', 'public.messages',
    'public.locations', 'public.location_shares', 'public.missions',
    'public.user_missions', 'public.avatar_items', 'public.posts',
    'public.stories', 'public.post_comments', 'public.post_likes',
    'public.post_reports', 'public.user_activity', 'storage.objects'
  ] LOOP
    EXECUTE pg_catalog.format(
      'DROP POLICY IF EXISTS active_account_required ON %s', v_table
    );
    EXECUTE pg_catalog.format(
      'CREATE POLICY active_account_required ON %s AS RESTRICTIVE '
      'FOR ALL TO authenticated '
      'USING (NOT private.is_user_blocked()) '
      'WITH CHECK (NOT private.is_user_blocked())',
      v_table
    );
  END LOOP;
END;
$migration$;

DROP POLICY IF EXISTS profiles_read_self_or_connection ON public.profiles;
CREATE POLICY profiles_read_self_or_connection
  ON public.profiles FOR SELECT TO authenticated
  USING (
    private.is_admin()
    OR id = (SELECT auth.uid())
    OR private.are_users_connected((SELECT auth.uid()), id)
  );

DROP POLICY IF EXISTS posts_read_self_or_connection ON public.posts;
CREATE POLICY posts_read_self_or_connection
  ON public.posts FOR SELECT TO authenticated
  USING (
    private.is_admin()
    OR (
      NOT is_hidden
      AND (
        author_id = (SELECT auth.uid())
        OR private.are_users_connected((SELECT auth.uid()), author_id)
      )
    )
  );

DROP POLICY IF EXISTS missions_read_active ON public.missions;
CREATE POLICY missions_read_active
  ON public.missions FOR SELECT TO authenticated
  USING (is_active OR private.is_admin());
DROP POLICY IF EXISTS missions_insert_admin ON public.missions;
CREATE POLICY missions_insert_admin
  ON public.missions FOR INSERT TO authenticated
  WITH CHECK (private.is_admin());
DROP POLICY IF EXISTS missions_update_admin ON public.missions;
CREATE POLICY missions_update_admin
  ON public.missions FOR UPDATE TO authenticated
  USING (private.is_admin())
  WITH CHECK (private.is_admin());
GRANT SELECT, INSERT, UPDATE ON public.missions TO authenticated;

DROP POLICY IF EXISTS post_reports_read_reporter_or_admin ON public.post_reports;
CREATE POLICY post_reports_read_reporter_or_admin
  ON public.post_reports FOR SELECT TO authenticated
  USING (reporter_id = (SELECT auth.uid()) OR private.is_admin());
DROP POLICY IF EXISTS post_reports_insert_self ON public.post_reports;
CREATE POLICY post_reports_insert_self
  ON public.post_reports FOR INSERT TO authenticated
  WITH CHECK (
    reporter_id = (SELECT auth.uid())
    AND post_id IS NOT NULL
  );
DROP POLICY IF EXISTS post_reports_update_admin ON public.post_reports;
CREATE POLICY post_reports_update_admin
  ON public.post_reports FOR UPDATE TO authenticated
  USING (private.is_admin())
  WITH CHECK (private.is_admin());

CREATE OR REPLACE FUNCTION private.capture_post_report_snapshot()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_author_id uuid;
  v_author_name text;
  v_body text;
BEGIN
  IF NEW.reporter_id <> (SELECT auth.uid()) THEN
    RAISE EXCEPTION 'reporter_must_be_current_user' USING ERRCODE = '42501';
  END IF;

  SELECT post.author_id, profile.display_name, post.body
    INTO v_author_id, v_author_name, v_body
  FROM public.posts AS post
  LEFT JOIN public.profiles AS profile ON profile.id = post.author_id
  WHERE post.id = NEW.post_id
    AND NOT post.is_hidden
    AND post.author_id <> NEW.reporter_id
    AND private.are_users_connected(NEW.reporter_id, post.author_id);

  IF NOT FOUND THEN
    RAISE EXCEPTION 'post_not_reportable' USING ERRCODE = 'P0002';
  END IF;

  NEW.post_author_id := v_author_id;
  NEW.post_author_name := COALESCE(NULLIF(v_author_name, ''), 'Thành viên');
  NEW.post_body := v_body;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION private.capture_post_report_snapshot()
  FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS post_reports_capture_snapshot ON public.post_reports;
CREATE TRIGGER post_reports_capture_snapshot
  BEFORE INSERT ON public.post_reports
  FOR EACH ROW EXECUTE FUNCTION private.capture_post_report_snapshot();

CREATE OR REPLACE FUNCTION public.admin_is_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT private.is_admin();
$function$;

CREATE OR REPLACE FUNCTION public.current_user_is_blocked()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT private.is_user_blocked();
$function$;

CREATE OR REPLACE FUNCTION public.record_app_activity(p_active_seconds integer)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_user_id uuid := (SELECT auth.uid());
  v_now timestamptz := pg_catalog.now();
  v_active_seconds integer := LEAST(75, GREATEST(0, COALESCE(p_active_seconds, 0)));
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'auth_required' USING ERRCODE = '28000';
  END IF;
  IF private.is_user_blocked() THEN
    RAISE EXCEPTION 'account_blocked' USING ERRCODE = '42501';
  END IF;

  INSERT INTO public.user_activity (user_id, total_active_seconds, last_seen_at)
  VALUES (v_user_id, v_active_seconds, v_now)
  ON CONFLICT (user_id) DO UPDATE SET
    total_active_seconds = public.user_activity.total_active_seconds
      + LEAST(
          EXCLUDED.total_active_seconds,
          GREATEST(
            0::bigint,
            FLOOR(EXTRACT(EPOCH FROM (v_now - public.user_activity.last_seen_at)))::bigint
          )
        ),
    last_seen_at = v_now,
    updated_at = v_now;
END;
$function$;

CREATE OR REPLACE FUNCTION public.admin_get_overview()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF NOT private.is_admin() THEN
    RAISE EXCEPTION 'admin_required' USING ERRCODE = '42501';
  END IF;

  RETURN pg_catalog.jsonb_build_object(
    'total_users', (SELECT pg_catalog.count(*) FROM auth.users),
    'blocked_users', (
      SELECT pg_catalog.count(*) FROM public.profiles WHERE is_blocked
    ),
    'total_posts', (SELECT pg_catalog.count(*) FROM public.posts),
    'pending_reports', (
      SELECT pg_catalog.count(*) FROM public.post_reports WHERE status = 'pending'
    ),
    'active_last_24h', (
      SELECT pg_catalog.count(*)
      FROM public.user_activity
      WHERE last_seen_at >= pg_catalog.now() - interval '24 hours'
    ),
    'total_likes', (SELECT pg_catalog.count(*) FROM public.post_likes),
    'total_missions', (
      SELECT pg_catalog.count(*) FROM public.missions WHERE is_active
    )
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.admin_list_users(p_search text DEFAULT NULL)
RETURNS TABLE (
  user_id uuid,
  email text,
  display_name text,
  bio text,
  block_reason text,
  created_at timestamptz,
  is_blocked boolean,
  level integer,
  xp integer,
  total_active_seconds bigint,
  last_active_at timestamptz,
  posts_count bigint,
  likes_received bigint,
  likes_given bigint,
  shares_received bigint,
  shares_sent bigint
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF NOT private.is_admin() THEN
    RAISE EXCEPTION 'admin_required' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT
    auth_user.id,
    auth_user.email::text,
    COALESCE(profile.display_name, ''),
    COALESCE(profile.bio, ''),
    COALESCE(profile.block_reason, ''),
    auth_user.created_at,
    COALESCE(profile.is_blocked, false),
    COALESCE(profile.level, 1),
    COALESCE(profile.xp, 0),
    COALESCE(activity.total_active_seconds, 0),
    activity.last_seen_at,
    post_stats.posts_count,
    post_stats.likes_received,
    post_stats.likes_given,
    post_stats.shares_received,
    post_stats.shares_sent
  FROM auth.users AS auth_user
  LEFT JOIN public.profiles AS profile ON profile.id = auth_user.id
  LEFT JOIN public.user_activity AS activity ON activity.user_id = auth_user.id
  LEFT JOIN LATERAL (
    SELECT
      (SELECT pg_catalog.count(*)
        FROM public.posts AS post
        WHERE post.author_id = auth_user.id) AS posts_count,
      (SELECT pg_catalog.count(*)
        FROM public.post_likes AS post_like
        JOIN public.posts AS post ON post.id = post_like.post_id
        WHERE post.author_id = auth_user.id) AS likes_received,
      (SELECT pg_catalog.count(*)
        FROM public.post_likes AS post_like
        WHERE post_like.user_id = auth_user.id) AS likes_given,
      (SELECT pg_catalog.count(*)
        FROM public.messages AS message
        JOIN public.posts AS post ON post.id = message.shared_post_id
        WHERE post.author_id = auth_user.id) AS shares_received,
      (SELECT pg_catalog.count(*)
        FROM public.messages AS message
        WHERE message.sender_id = auth_user.id
          AND message.shared_post_id IS NOT NULL) AS shares_sent
  ) AS post_stats ON true
  WHERE NULLIF(pg_catalog.btrim(p_search), '') IS NULL
    OR auth_user.email ILIKE '%' || pg_catalog.btrim(p_search) || '%'
    OR COALESCE(profile.display_name, '') ILIKE '%' || pg_catalog.btrim(p_search) || '%'
    OR auth_user.id::text ILIKE '%' || pg_catalog.btrim(p_search) || '%'
  ORDER BY auth_user.created_at DESC
  LIMIT 250;
END;
$function$;

CREATE OR REPLACE FUNCTION public.admin_update_user_profile(
  p_target_user_id uuid,
  p_display_name text,
  p_bio text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF NOT private.is_admin() THEN
    RAISE EXCEPTION 'admin_required' USING ERRCODE = '42501';
  END IF;
  IF p_display_name IS NULL OR pg_catalog.length(pg_catalog.btrim(p_display_name)) = 0
     OR pg_catalog.length(pg_catalog.btrim(p_display_name)) > 80 THEN
    RAISE EXCEPTION 'invalid_display_name' USING ERRCODE = '22023';
  END IF;
  IF pg_catalog.length(COALESCE(p_bio, '')) > 280 THEN
    RAISE EXCEPTION 'bio_too_long' USING ERRCODE = '22023';
  END IF;

  UPDATE public.profiles
  SET display_name = pg_catalog.btrim(p_display_name),
      bio = COALESCE(pg_catalog.btrim(p_bio), '')
  WHERE id = p_target_user_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'profile_not_found' USING ERRCODE = 'P0002';
  END IF;

  INSERT INTO public.admin_audit_log (actor_id, target_user_id, action, details)
  VALUES (
    (SELECT auth.uid()), p_target_user_id, 'user_profile_updated',
    pg_catalog.jsonb_build_object('display_name', pg_catalog.btrim(p_display_name))
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.admin_set_user_blocked(
  p_target_user_id uuid,
  p_blocked boolean,
  p_reason text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF NOT private.is_admin() THEN
    RAISE EXCEPTION 'admin_required' USING ERRCODE = '42501';
  END IF;
  IF p_target_user_id = (SELECT auth.uid()) THEN
    RAISE EXCEPTION 'cannot_block_self' USING ERRCODE = '22023';
  END IF;
  IF EXISTS (
    SELECT 1 FROM private.admin_users WHERE user_id = p_target_user_id
  ) THEN
    RAISE EXCEPTION 'cannot_block_admin' USING ERRCODE = '22023';
  END IF;
  IF pg_catalog.length(COALESCE(p_reason, '')) > 500 THEN
    RAISE EXCEPTION 'reason_too_long' USING ERRCODE = '22023';
  END IF;

  UPDATE public.profiles
  SET is_blocked = p_blocked,
      blocked_at = CASE WHEN p_blocked THEN pg_catalog.now() ELSE NULL END,
      blocked_by = CASE WHEN p_blocked THEN (SELECT auth.uid()) ELSE NULL END,
      block_reason = CASE
        WHEN p_blocked THEN NULLIF(pg_catalog.btrim(COALESCE(p_reason, '')), '')
        ELSE NULL
      END
  WHERE id = p_target_user_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'profile_not_found' USING ERRCODE = 'P0002';
  END IF;

  INSERT INTO public.admin_audit_log (actor_id, target_user_id, action, details)
  VALUES (
    (SELECT auth.uid()), p_target_user_id,
    CASE WHEN p_blocked THEN 'user_blocked' ELSE 'user_unblocked' END,
    pg_catalog.jsonb_build_object('reason', NULLIF(pg_catalog.btrim(COALESCE(p_reason, '')), ''))
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.admin_can_delete_user(p_target_user_id uuid)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF NOT private.is_admin() THEN
    RAISE EXCEPTION 'admin_required' USING ERRCODE = '42501';
  END IF;
  IF p_target_user_id = (SELECT auth.uid()) THEN
    RAISE EXCEPTION 'cannot_delete_self' USING ERRCODE = '22023';
  END IF;
  IF EXISTS (
    SELECT 1 FROM private.admin_users WHERE user_id = p_target_user_id
  ) THEN
    RAISE EXCEPTION 'cannot_delete_admin' USING ERRCODE = '22023';
  END IF;
  RETURN EXISTS (SELECT 1 FROM auth.users WHERE id = p_target_user_id);
END;
$function$;

CREATE OR REPLACE FUNCTION public.admin_award_user_xp(
  p_target_user_id uuid,
  p_delta integer,
  p_reason text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_profile public.profiles%ROWTYPE;
  v_new_xp integer;
BEGIN
  IF NOT private.is_admin() THEN
    RAISE EXCEPTION 'admin_required' USING ERRCODE = '42501';
  END IF;
  IF p_delta = 0 OR p_delta NOT BETWEEN -10000 AND 10000 THEN
    RAISE EXCEPTION 'xp_delta_out_of_range' USING ERRCODE = '22023';
  END IF;
  IF pg_catalog.length(COALESCE(p_reason, '')) > 500 THEN
    RAISE EXCEPTION 'reason_too_long' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_profile FROM public.profiles
  WHERE id = p_target_user_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'profile_not_found' USING ERRCODE = 'P0002';
  END IF;

  v_new_xp := GREATEST(0, v_profile.xp + p_delta);
  UPDATE public.profiles
  SET xp = v_new_xp, level = (v_new_xp / 100) + 1
  WHERE id = p_target_user_id;

  INSERT INTO public.admin_audit_log (actor_id, target_user_id, action, details)
  VALUES (
    (SELECT auth.uid()), p_target_user_id, 'user_xp_adjusted',
    pg_catalog.jsonb_build_object('delta', p_delta, 'reason', p_reason, 'total_xp', v_new_xp)
  );

  RETURN pg_catalog.jsonb_build_object(
    'xp', v_new_xp,
    'level', (v_new_xp / 100) + 1,
    'old_xp', v_profile.xp
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.admin_upsert_mission(
  p_id uuid,
  p_code text,
  p_title text,
  p_description text,
  p_xp_reward integer,
  p_cadence text,
  p_claim_rule text,
  p_is_active boolean,
  p_sort_order integer
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_mission_id uuid;
BEGIN
  IF NOT private.is_admin() THEN
    RAISE EXCEPTION 'admin_required' USING ERRCODE = '42501';
  END IF;
  IF p_code !~ '^[a-z0-9_]{1,100}$' THEN
    RAISE EXCEPTION 'invalid_mission_code' USING ERRCODE = '22023';
  END IF;
  IF pg_catalog.length(pg_catalog.btrim(p_title)) NOT BETWEEN 1 AND 160
     OR pg_catalog.length(COALESCE(p_description, '')) > 1000 THEN
    RAISE EXCEPTION 'invalid_mission_text' USING ERRCODE = '22023';
  END IF;
  IF p_xp_reward NOT BETWEEN 1 AND 10000
     OR p_cadence NOT IN ('once', 'daily')
     OR p_claim_rule NOT IN (
       'daily_chat', 'share_location', 'update_bio', 'admin_grant'
     ) THEN
    RAISE EXCEPTION 'invalid_mission_settings' USING ERRCODE = '22023';
  END IF;

  IF p_id IS NULL THEN
    INSERT INTO public.missions (
      code, title, description, xp_reward, cadence, claim_rule, is_active, sort_order
    ) VALUES (
      p_code, pg_catalog.btrim(p_title), COALESCE(pg_catalog.btrim(p_description), ''),
      p_xp_reward, p_cadence, p_claim_rule, p_is_active, p_sort_order
    ) RETURNING id INTO v_mission_id;
  ELSE
    UPDATE public.missions
    SET code = p_code,
        title = pg_catalog.btrim(p_title),
        description = COALESCE(pg_catalog.btrim(p_description), ''),
        xp_reward = p_xp_reward,
        cadence = p_cadence,
        claim_rule = p_claim_rule,
        is_active = p_is_active,
        sort_order = p_sort_order
    WHERE id = p_id
    RETURNING id INTO v_mission_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'mission_not_found' USING ERRCODE = 'P0002';
    END IF;
  END IF;

  INSERT INTO public.admin_audit_log (actor_id, action, details)
  VALUES (
    (SELECT auth.uid()), 'mission_saved',
    pg_catalog.jsonb_build_object('mission_id', v_mission_id, 'code', p_code)
  );
  RETURN v_mission_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.admin_award_mission(
  p_target_user_id uuid,
  p_mission_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_mission public.missions%ROWTYPE;
  v_user_mission public.user_missions%ROWTYPE;
  v_profile public.profiles%ROWTYPE;
  v_today date := (pg_catalog.timezone('UTC', pg_catalog.now()))::date;
  v_new_xp integer;
  v_new_level integer;
BEGIN
  IF NOT private.is_admin() THEN
    RAISE EXCEPTION 'admin_required' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_mission FROM public.missions
  WHERE id = p_mission_id AND is_active;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'mission_not_found' USING ERRCODE = 'P0002';
  END IF;

  INSERT INTO public.user_missions (user_id, mission_id)
  VALUES (p_target_user_id, p_mission_id)
  ON CONFLICT (user_id, mission_id) DO NOTHING;
  SELECT * INTO v_user_mission FROM public.user_missions
  WHERE user_id = p_target_user_id AND mission_id = p_mission_id
  FOR UPDATE;

  IF v_mission.cadence = 'once' AND v_user_mission.status = 'completed' THEN
    RAISE EXCEPTION 'mission_already_completed' USING ERRCODE = 'P0001';
  END IF;
  IF v_mission.cadence = 'daily'
     AND v_user_mission.last_completed_on = v_today THEN
    RAISE EXCEPTION 'mission_already_completed' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_profile FROM public.profiles
  WHERE id = p_target_user_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'profile_not_found' USING ERRCODE = 'P0002';
  END IF;

  v_new_xp := v_profile.xp + v_mission.xp_reward;
  v_new_level := (v_new_xp / 100) + 1;
  UPDATE public.user_missions
  SET status = 'completed',
      completed_at = pg_catalog.now(),
      last_completed_on = v_today,
      completion_count = completion_count + 1,
      xp_awarded = v_mission.xp_reward,
      progress = progress || pg_catalog.jsonb_build_object(
        'last_completed_on', v_today,
        'completion_count', completion_count + 1,
        'awarded_by_admin', true
      )
  WHERE user_id = p_target_user_id AND mission_id = p_mission_id;
  UPDATE public.profiles SET xp = v_new_xp, level = v_new_level
  WHERE id = p_target_user_id;

  INSERT INTO public.admin_audit_log (actor_id, target_user_id, action, details)
  VALUES (
    (SELECT auth.uid()), p_target_user_id, 'mission_awarded',
    pg_catalog.jsonb_build_object(
      'mission_id', p_mission_id, 'xp_reward', v_mission.xp_reward
    )
  );

  RETURN pg_catalog.jsonb_build_object(
    'mission_title', v_mission.title,
    'xp_reward', v_mission.xp_reward,
    'total_xp', v_new_xp,
    'new_level', v_new_level
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.admin_list_reports()
RETURNS TABLE (
  report_id uuid,
  post_id uuid,
  reporter_id uuid,
  reporter_email text,
  reporter_name text,
  post_author_id uuid,
  post_author_name text,
  post_body text,
  reason text,
  details text,
  status text,
  resolution_action text,
  resolution_note text,
  created_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF NOT private.is_admin() THEN
    RAISE EXCEPTION 'admin_required' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT report.id, report.post_id, report.reporter_id,
    reporter.email::text,
    COALESCE(reporter_profile.display_name, reporter.email::text, 'Thành viên'),
    report.post_author_id, report.post_author_name, report.post_body,
    report.reason, report.details, report.status,
    report.resolution_action, report.resolution_note, report.created_at
  FROM public.post_reports AS report
  LEFT JOIN auth.users AS reporter ON reporter.id = report.reporter_id
  LEFT JOIN public.profiles AS reporter_profile ON reporter_profile.id = report.reporter_id
  ORDER BY CASE WHEN report.status = 'pending' THEN 0 ELSE 1 END,
    report.created_at DESC
  LIMIT 500;
END;
$function$;

CREATE OR REPLACE FUNCTION public.admin_moderate_post_report(
  p_report_id uuid,
  p_action text,
  p_note text DEFAULT ''
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_report public.post_reports%ROWTYPE;
BEGIN
  IF NOT private.is_admin() THEN
    RAISE EXCEPTION 'admin_required' USING ERRCODE = '42501';
  END IF;
  IF p_action NOT IN ('hide', 'dismiss', 'restore') THEN
    RAISE EXCEPTION 'invalid_moderation_action' USING ERRCODE = '22023';
  END IF;
  IF pg_catalog.length(COALESCE(p_note, '')) > 1000 THEN
    RAISE EXCEPTION 'moderation_note_too_long' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_report FROM public.post_reports
  WHERE id = p_report_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'report_not_found' USING ERRCODE = 'P0002';
  END IF;
  IF p_action IN ('hide', 'dismiss') AND v_report.status <> 'pending' THEN
    RAISE EXCEPTION 'report_already_reviewed' USING ERRCODE = 'P0001';
  END IF;
  IF p_action = 'restore'
     AND (v_report.status <> 'resolved'
       OR v_report.resolution_action IS DISTINCT FROM 'hide') THEN
    RAISE EXCEPTION 'post_not_hidden_by_this_report' USING ERRCODE = '22023';
  END IF;

  IF p_action = 'hide' THEN
    UPDATE public.posts SET is_hidden = true WHERE id = v_report.post_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'post_not_found' USING ERRCODE = 'P0002';
    END IF;
  ELSIF p_action = 'restore' THEN
    IF v_report.resolution_action IS DISTINCT FROM 'hide' OR v_report.post_id IS NULL THEN
      RAISE EXCEPTION 'post_not_hidden_by_this_report' USING ERRCODE = '22023';
    END IF;
    IF EXISTS (
      SELECT 1
      FROM public.post_reports AS other_report
      WHERE other_report.post_id = v_report.post_id
        AND other_report.id <> v_report.id
        AND other_report.status = 'resolved'
        AND other_report.resolution_action = 'hide'
    ) THEN
      RAISE EXCEPTION 'post_has_other_active_moderation' USING ERRCODE = '22023';
    END IF;
    UPDATE public.posts SET is_hidden = false WHERE id = v_report.post_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'post_not_found' USING ERRCODE = 'P0002';
    END IF;
  END IF;

  UPDATE public.post_reports
  SET status = CASE WHEN p_action = 'dismiss' THEN 'dismissed' ELSE 'resolved' END,
      resolution_action = p_action,
      resolution_note = pg_catalog.btrim(COALESCE(p_note, '')),
      resolved_by = (SELECT auth.uid()),
      resolved_at = pg_catalog.now()
  WHERE id = p_report_id;

  INSERT INTO public.admin_audit_log (actor_id, target_user_id, action, details)
  VALUES (
    (SELECT auth.uid()), v_report.post_author_id, 'post_report_reviewed',
    pg_catalog.jsonb_build_object(
      'report_id', p_report_id, 'action', p_action, 'note', p_note
    )
  );
END;
$function$;

-- The mission editor can create custom rules. Custom tasks are awarded by an
-- admin; built-in eligibility is applied by the normal claim function.
CREATE OR REPLACE FUNCTION public.claim_mission(p_code text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_user_id uuid := (SELECT auth.uid());
  v_mission public.missions%ROWTYPE;
  v_user_mission public.user_missions%ROWTYPE;
  v_profile public.profiles%ROWTYPE;
  v_today date := (pg_catalog.timezone('UTC', pg_catalog.now()))::date;
  v_eligible boolean := false;
  v_new_xp integer;
  v_new_level integer;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'auth_required' USING ERRCODE = '28000';
  END IF;
  IF private.is_user_blocked() THEN
    RAISE EXCEPTION 'account_blocked' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_mission FROM public.missions
  WHERE code = pg_catalog.btrim(p_code) AND is_active;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'mission_not_found' USING ERRCODE = 'P0002';
  END IF;

  CASE v_mission.claim_rule
    WHEN 'daily_chat' THEN
      v_eligible := EXISTS (
        SELECT 1 FROM public.messages AS message
        WHERE (message.sender_id = v_user_id OR message.recipient_id = v_user_id)
          AND message.created_at >= (v_today::timestamp AT TIME ZONE 'UTC')
          AND message.created_at < ((v_today + 1)::timestamp AT TIME ZONE 'UTC')
      );
    WHEN 'share_location' THEN
      v_eligible := EXISTS (
        SELECT 1
        FROM public.location_shares AS share
        JOIN public.locations AS location ON location.user_id = share.user_id
        WHERE share.user_id = v_user_id AND share.is_sharing
          AND location.is_sharing
          AND location.updated_at >= pg_catalog.now() - interval '5 minutes'
      );
    WHEN 'update_bio' THEN
      v_eligible := EXISTS (
        SELECT 1 FROM public.profiles AS profile
        WHERE profile.id = v_user_id
          AND pg_catalog.length(pg_catalog.btrim(profile.bio)) > 0
      );
    ELSE
      v_eligible := false;
  END CASE;

  IF NOT v_eligible THEN
    RAISE EXCEPTION 'mission_not_ready' USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO public.user_missions (user_id, mission_id)
  VALUES (v_user_id, v_mission.id)
  ON CONFLICT (user_id, mission_id) DO NOTHING;
  SELECT * INTO v_user_mission FROM public.user_missions
  WHERE user_id = v_user_id AND mission_id = v_mission.id FOR UPDATE;

  IF v_mission.cadence = 'once' AND v_user_mission.status = 'completed' THEN
    RAISE EXCEPTION 'mission_already_completed' USING ERRCODE = 'P0001';
  END IF;
  IF v_mission.cadence = 'daily' AND v_user_mission.last_completed_on = v_today THEN
    RAISE EXCEPTION 'mission_already_completed' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_profile FROM public.profiles WHERE id = v_user_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'profile_not_found' USING ERRCODE = 'P0002';
  END IF;
  v_new_xp := v_profile.xp + v_mission.xp_reward;
  v_new_level := (v_new_xp / 100) + 1;

  UPDATE public.user_missions
  SET status = 'completed', completed_at = pg_catalog.now(),
      last_completed_on = v_today, completion_count = completion_count + 1,
      xp_awarded = v_mission.xp_reward,
      progress = progress || pg_catalog.jsonb_build_object(
        'last_completed_on', v_today,
        'completion_count', completion_count + 1
      )
  WHERE user_id = v_user_id AND mission_id = v_mission.id;
  UPDATE public.profiles SET xp = v_new_xp, level = v_new_level
  WHERE id = v_user_id;

  RETURN pg_catalog.jsonb_build_object(
    'mission_code', v_mission.code,
    'xp_reward', v_mission.xp_reward,
    'total_xp', v_new_xp,
    'old_level', v_profile.level,
    'new_level', v_new_level,
    'leveled_up', v_new_level > v_profile.level,
    'last_completed_on', v_today
  );
END;
$function$;

-- Keep function execution explicit; no unauthenticated user can call admin RPCs.
REVOKE ALL ON FUNCTION public.admin_is_admin() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.current_user_is_blocked() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.record_app_activity(integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.admin_get_overview() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.admin_list_users(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.admin_update_user_profile(uuid, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.admin_set_user_blocked(uuid, boolean, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.admin_can_delete_user(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.admin_award_user_xp(uuid, integer, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.admin_upsert_mission(uuid, text, text, text, integer, text, text, boolean, integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.admin_award_mission(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.admin_list_reports() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.admin_moderate_post_report(uuid, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.claim_mission(text) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.admin_is_admin() TO authenticated;
GRANT EXECUTE ON FUNCTION public.current_user_is_blocked() TO authenticated;
GRANT EXECUTE ON FUNCTION public.record_app_activity(integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_get_overview() TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_list_users(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_update_user_profile(uuid, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_set_user_blocked(uuid, boolean, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_can_delete_user(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_award_user_xp(uuid, integer, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_upsert_mission(uuid, text, text, text, integer, text, text, boolean, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_award_mission(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_list_reports() TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_moderate_post_report(uuid, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.claim_mission(text) TO authenticated;

COMMENT ON TABLE public.user_activity IS
  'Approximate foreground usage time recorded by authenticated app heartbeats.';
COMMENT ON TABLE public.post_reports IS
  'User-submitted reports with a post snapshot retained after moderation.';
COMMENT ON TABLE public.admin_audit_log IS
  'Administrative actions recorded by trusted database functions and Edge Functions.';

NOTIFY pgrst, 'reload schema';

COMMIT;
