BEGIN;

ALTER TABLE public.missions
  ADD COLUMN xp_reward integer NOT NULL DEFAULT 25
    CHECK (xp_reward BETWEEN 1 AND 10000),
  ADD COLUMN cadence text NOT NULL DEFAULT 'once'
    CHECK (cadence IN ('once', 'daily'));

ALTER TABLE public.user_missions
  ADD COLUMN last_completed_on date,
  ADD COLUMN completion_count integer NOT NULL DEFAULT 0
    CHECK (completion_count >= 0),
  ADD COLUMN xp_awarded integer NOT NULL DEFAULT 0
    CHECK (xp_awarded >= 0);

-- Keep one-time completion records intact: deleting a row would let a client
-- reset its own mission and claim the same reward again.
REVOKE DELETE ON TABLE public.user_missions FROM authenticated;
DROP POLICY IF EXISTS user_missions_delete_self ON public.user_missions;

CREATE TABLE public.avatar_items (
  code text PRIMARY KEY CHECK (code ~ '^[a-z0-9_]{1,80}$'),
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 100),
  description text NOT NULL DEFAULT '',
  kind text NOT NULL CHECK (kind IN ('frame', 'accessory')),
  level_required integer NOT NULL CHECK (level_required >= 2),
  style_key text NOT NULL CHECK (style_key ~ '^[a-z0-9-]{1,80}$'),
  is_active boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.avatar_items ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE public.avatar_items FROM anon, authenticated;
GRANT SELECT ON TABLE public.avatar_items TO authenticated;
GRANT ALL PRIVILEGES ON TABLE public.avatar_items TO service_role;

CREATE POLICY avatar_items_read_active
  ON public.avatar_items FOR SELECT TO authenticated
  USING (is_active);

INSERT INTO public.missions (
  code, title, description, xp_reward, cadence, is_active, sort_order
)
VALUES
  (
    'daily_chat',
    'Gửi một tin nhắn',
    'Giữ cuộc trò chuyện gần gũi bằng một tin nhắn trong ngày.',
    25,
    'daily',
    true,
    10
  ),
  (
    'share_location',
    'Chia sẻ vị trí',
    'Bật chia sẻ vị trí để người thân biết bạn đang an toàn.',
    30,
    'daily',
    true,
    20
  ),
  (
    'update_bio',
    'Viết đôi dòng về bạn',
    'Thêm bio vào trang cá nhân để bạn bè hiểu bạn hơn.',
    40,
    'once',
    true,
    30
  )
ON CONFLICT (code) DO UPDATE
SET
  title = EXCLUDED.title,
  description = EXCLUDED.description,
  xp_reward = EXCLUDED.xp_reward,
  cadence = EXCLUDED.cadence,
  is_active = EXCLUDED.is_active,
  sort_order = EXCLUDED.sort_order;

INSERT INTO public.avatar_items (
  code, title, description, kind, level_required, style_key, sort_order
)
VALUES
  ('frame_rose', 'Khung hoa hồng', 'Viền hồng dịu dàng cho ảnh đại diện.', 'frame', 2, 'frame-rose', 10),
  ('accessory_star', 'Ngôi sao nhỏ', 'Một ánh sao lấp lánh bên avatar.', 'accessory', 3, 'accessory-star', 20),
  ('frame_lilac', 'Khung tử đinh hương', 'Sắc tím mộng mơ quanh ảnh của bạn.', 'frame', 4, 'frame-lilac', 30),
  ('accessory_leaf', 'Lá xanh', 'Điểm xuyết chiếc lá bé xinh.', 'accessory', 5, 'accessory-leaf', 40),
  ('frame_sunset', 'Khung hoàng hôn', 'Dải màu ấm như nắng cuối ngày.', 'frame', 6, 'frame-sunset', 50),
  ('accessory_heart', 'Trái tim', 'Gửi một chút yêu thương mỗi ngày.', 'accessory', 7, 'accessory-heart', 60),
  ('frame_pearl', 'Khung ngọc trai', 'Viền sáng thanh lịch và dịu mắt.', 'frame', 8, 'frame-pearl', 70),
  ('accessory_moon', 'Trăng khuyết', 'Vầng trăng nhỏ cho đêm bình yên.', 'accessory', 9, 'accessory-moon', 80),
  ('frame_rainbow', 'Khung cầu vồng', 'Một vòng màu rực rỡ quanh avatar.', 'frame', 10, 'frame-rainbow', 90),
  ('accessory_butterfly', 'Cánh bướm', 'Đôi cánh nhỏ cho hành trình mới.', 'accessory', 11, 'accessory-butterfly', 100)
ON CONFLICT (code) DO UPDATE
SET
  title = EXCLUDED.title,
  description = EXCLUDED.description,
  kind = EXCLUDED.kind,
  level_required = EXCLUDED.level_required,
  style_key = EXCLUDED.style_key,
  is_active = true,
  sort_order = EXCLUDED.sort_order;

ALTER TABLE public.profiles
  ADD COLUMN equipped_frame text REFERENCES public.avatar_items (code)
    ON DELETE SET NULL,
  ADD COLUMN equipped_accessory text REFERENCES public.avatar_items (code)
    ON DELETE SET NULL;

-- Rewards are calculated and applied in one privileged transaction. The
-- browser can request a claim but cannot submit progress, XP, or a level.
CREATE FUNCTION public.claim_mission(p_code text)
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

  SELECT * INTO v_mission
  FROM public.missions AS mission
  WHERE mission.code = pg_catalog.btrim(p_code)
    AND mission.is_active;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'mission_not_found' USING ERRCODE = 'P0002';
  END IF;

  CASE v_mission.code
    WHEN 'daily_chat' THEN
      v_eligible := EXISTS (
        SELECT 1
        FROM public.messages AS message
        WHERE (message.sender_id = v_user_id OR message.recipient_id = v_user_id)
          AND message.created_at >= (v_today::timestamp AT TIME ZONE 'UTC')
          AND message.created_at < ((v_today + 1)::timestamp AT TIME ZONE 'UTC')
      );
    WHEN 'share_location' THEN
      v_eligible := EXISTS (
        SELECT 1
        FROM public.location_shares AS share
        JOIN public.locations AS location ON location.user_id = share.user_id
        WHERE share.user_id = v_user_id
          AND share.is_sharing
          AND location.is_sharing
          AND location.updated_at >= pg_catalog.now() - interval '5 minutes'
      );
    WHEN 'update_bio' THEN
      v_eligible := EXISTS (
        SELECT 1
        FROM public.profiles AS profile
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

  SELECT * INTO v_user_mission
  FROM public.user_missions AS user_mission
  WHERE user_mission.user_id = v_user_id
    AND user_mission.mission_id = v_mission.id
  FOR UPDATE;

  IF v_mission.cadence = 'once'
     AND v_user_mission.status = 'completed' THEN
    RAISE EXCEPTION 'mission_already_completed' USING ERRCODE = 'P0001';
  END IF;

  IF v_mission.cadence = 'daily'
     AND v_user_mission.last_completed_on = v_today THEN
    RAISE EXCEPTION 'mission_already_completed' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_profile
  FROM public.profiles AS profile
  WHERE profile.id = v_user_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'profile_not_found' USING ERRCODE = 'P0002';
  END IF;

  v_new_xp := v_profile.xp + v_mission.xp_reward;
  v_new_level := (v_new_xp / 100) + 1;

  UPDATE public.user_missions
  SET
    status = 'completed',
    completed_at = pg_catalog.now(),
    last_completed_on = v_today,
    completion_count = completion_count + 1,
    xp_awarded = v_mission.xp_reward,
    progress = progress || pg_catalog.jsonb_build_object(
      'last_completed_on', v_today,
      'completion_count', completion_count + 1
    )
  WHERE user_id = v_user_id
    AND mission_id = v_mission.id;

  UPDATE public.profiles
  SET xp = v_new_xp, level = v_new_level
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

REVOKE ALL ON FUNCTION public.claim_mission(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_mission(text) TO authenticated;

CREATE FUNCTION public.equip_avatar_item(p_code text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_user_id uuid := (SELECT auth.uid());
  v_item public.avatar_items%ROWTYPE;
  v_level integer;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'auth_required' USING ERRCODE = '28000';
  END IF;

  SELECT * INTO v_item
  FROM public.avatar_items AS item
  WHERE item.code = p_code
    AND item.is_active;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'item_not_found' USING ERRCODE = 'P0002';
  END IF;

  SELECT profile.level INTO v_level
  FROM public.profiles AS profile
  WHERE profile.id = v_user_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'profile_not_found' USING ERRCODE = 'P0002';
  END IF;

  IF v_level < v_item.level_required THEN
    RAISE EXCEPTION 'item_locked' USING ERRCODE = 'P0001';
  END IF;

  IF v_item.kind = 'frame' THEN
    UPDATE public.profiles
    SET equipped_frame = v_item.code
    WHERE id = v_user_id;
  ELSE
    UPDATE public.profiles
    SET equipped_accessory = v_item.code
    WHERE id = v_user_id;
  END IF;

  RETURN pg_catalog.jsonb_build_object(
    'equipped_code', v_item.code,
    'kind', v_item.kind
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.equip_avatar_item(text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.equip_avatar_item(text) TO authenticated;

COMMENT ON FUNCTION public.claim_mission(text) IS
  'Verifies mission conditions and awards XP atomically; clients cannot supply XP or completion state.';
COMMENT ON FUNCTION public.equip_avatar_item(text) IS
  'Equips one active avatar item after checking the caller level.';

COMMIT;
