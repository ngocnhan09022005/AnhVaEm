BEGIN;

-- Helper functions stay in a non-exposed schema. The connection checker is
-- SECURITY DEFINER so policies can inspect accepted connections without
-- recursively invoking the connections table's own RLS policies.
CREATE SCHEMA IF NOT EXISTS private;
REVOKE ALL ON SCHEMA private FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA private TO authenticated;

CREATE TABLE public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users (id) ON DELETE CASCADE,
  display_name text NOT NULL DEFAULT '' CHECK (char_length(display_name) <= 80),
  avatar_url text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.connections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  requester_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  addressee_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'accepted')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT connections_no_self CHECK (requester_id <> addressee_id)
);

-- One relationship row per unordered pair prevents duplicate/reversed invites.
CREATE UNIQUE INDEX connections_unique_pair_idx
  ON public.connections (
    LEAST(requester_id, addressee_id),
    GREATEST(requester_id, addressee_id)
  );
CREATE INDEX connections_requester_idx ON public.connections (requester_id);
CREATE INDEX connections_addressee_idx ON public.connections (addressee_id);
CREATE INDEX connections_accepted_requester_idx
  ON public.connections (requester_id, addressee_id)
  WHERE status = 'accepted';
CREATE INDEX connections_accepted_addressee_idx
  ON public.connections (addressee_id, requester_id)
  WHERE status = 'accepted';

CREATE TABLE public.messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sender_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  recipient_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  body text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  read_at timestamptz,
  CONSTRAINT messages_no_self CHECK (sender_id <> recipient_id),
  CONSTRAINT messages_body_length CHECK (
    char_length(btrim(body)) BETWEEN 1 AND 5000
  )
);

CREATE INDEX messages_sender_thread_idx
  ON public.messages (sender_id, recipient_id, created_at DESC);
CREATE INDEX messages_recipient_thread_idx
  ON public.messages (recipient_id, sender_id, created_at DESC);

-- One current location per user. Sharing is off until the user opts in.
CREATE TABLE public.locations (
  user_id uuid PRIMARY KEY REFERENCES auth.users (id) ON DELETE CASCADE,
  latitude double precision NOT NULL CHECK (latitude BETWEEN -90 AND 90),
  longitude double precision NOT NULL CHECK (longitude BETWEEN -180 AND 180),
  accuracy_m double precision CHECK (
    accuracy_m IS NULL OR accuracy_m BETWEEN 0 AND 1000000
  ),
  heading double precision CHECK (heading IS NULL OR heading >= 0 AND heading < 360),
  speed_mps double precision CHECK (
    speed_mps IS NULL OR speed_mps BETWEEN 0 AND 10000
  ),
  is_sharing boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.missions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE CHECK (char_length(code) BETWEEN 1 AND 100),
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 160),
  description text NOT NULL DEFAULT '',
  avatar_reward text,
  is_active boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX missions_active_order_idx
  ON public.missions (sort_order, created_at)
  WHERE is_active = true;

CREATE TABLE public.user_missions (
  user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  mission_id uuid NOT NULL REFERENCES public.missions (id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'in_progress'
    CHECK (status IN ('in_progress', 'completed')),
  progress jsonb NOT NULL DEFAULT '{}'::jsonb
    CHECK (jsonb_typeof(progress) = 'object'),
  completed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, mission_id)
);

CREATE INDEX user_missions_mission_idx ON public.user_missions (mission_id);

CREATE FUNCTION private.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $function$
BEGIN
  NEW.updated_at := pg_catalog.now();
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION private.set_updated_at() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER profiles_set_updated_at
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();
CREATE TRIGGER connections_set_updated_at
  BEFORE UPDATE ON public.connections
  FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();
CREATE TRIGGER locations_set_updated_at
  BEFORE UPDATE ON public.locations
  FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();
CREATE TRIGGER user_missions_set_updated_at
  BEFORE UPDATE ON public.user_missions
  FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();

-- Only returns true for a pair containing the caller, avoiding a relationship
-- lookup oracle if this helper is ever invoked directly by an authenticated user.
CREATE FUNCTION private.are_users_connected(p_user_a uuid, p_user_b uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT p_user_a IS NOT NULL
    AND p_user_b IS NOT NULL
    AND p_user_a <> p_user_b
    AND (SELECT auth.uid()) IN (p_user_a, p_user_b)
    AND EXISTS (
      SELECT 1
      FROM public.connections AS connection_row
      WHERE connection_row.status = 'accepted'
        AND (
          (connection_row.requester_id = p_user_a
            AND connection_row.addressee_id = p_user_b)
          OR
          (connection_row.requester_id = p_user_b
            AND connection_row.addressee_id = p_user_a)
        )
    );
$function$;

REVOKE ALL ON FUNCTION private.are_users_connected(uuid, uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.are_users_connected(uuid, uuid)
  TO authenticated;

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.connections ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.locations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.missions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_missions ENABLE ROW LEVEL SECURITY;

-- Remove any broad default API grants, then grant only needed operations.
REVOKE ALL PRIVILEGES ON TABLE
  public.profiles,
  public.connections,
  public.messages,
  public.locations,
  public.missions,
  public.user_missions
FROM anon, authenticated;
GRANT USAGE ON SCHEMA public TO authenticated;

GRANT SELECT ON public.profiles TO authenticated;
GRANT INSERT (id, display_name, avatar_url) ON public.profiles TO authenticated;
GRANT UPDATE (display_name, avatar_url) ON public.profiles TO authenticated;

GRANT SELECT, DELETE ON public.connections TO authenticated;
GRANT INSERT (requester_id, addressee_id) ON public.connections TO authenticated;
GRANT UPDATE (status) ON public.connections TO authenticated;

GRANT SELECT, DELETE ON public.messages TO authenticated;
GRANT INSERT (sender_id, recipient_id, body) ON public.messages TO authenticated;
GRANT UPDATE (read_at) ON public.messages TO authenticated;

GRANT SELECT, DELETE ON public.locations TO authenticated;
GRANT INSERT (
  user_id,
  latitude,
  longitude,
  accuracy_m,
  heading,
  speed_mps,
  is_sharing
) ON public.locations TO authenticated;
GRANT UPDATE (
  latitude,
  longitude,
  accuracy_m,
  heading,
  speed_mps,
  is_sharing
) ON public.locations TO authenticated;

GRANT SELECT ON public.missions TO authenticated;

GRANT SELECT, DELETE ON public.user_missions TO authenticated;
GRANT INSERT (user_id, mission_id, progress)
  ON public.user_missions TO authenticated;
-- Clients may update progress only; trusted server code controls completion.
GRANT UPDATE (progress) ON public.user_missions TO authenticated;

-- Trusted server-side code may administer catalog and mission completion.
-- Never expose a service-role/secret key in browser code.
GRANT ALL PRIVILEGES ON TABLE
  public.profiles,
  public.connections,
  public.messages,
  public.locations,
  public.missions,
  public.user_missions
TO service_role;

-- Profiles: owners manage their row; accepted connections may read it.
CREATE POLICY profiles_read_self_or_connection
  ON public.profiles FOR SELECT TO authenticated
  USING (
    id = (SELECT auth.uid())
    OR private.are_users_connected((SELECT auth.uid()), id)
  );
CREATE POLICY profiles_insert_self
  ON public.profiles FOR INSERT TO authenticated
  WITH CHECK (id = (SELECT auth.uid()));
CREATE POLICY profiles_update_self
  ON public.profiles FOR UPDATE TO authenticated
  USING (id = (SELECT auth.uid()))
  WITH CHECK (id = (SELECT auth.uid()));

-- Connections: only participants can see/remove a request; only its recipient
-- can accept a pending request. The sender creates it as pending by default.
CREATE POLICY connections_read_participants
  ON public.connections FOR SELECT TO authenticated
  USING (
    requester_id = (SELECT auth.uid())
    OR addressee_id = (SELECT auth.uid())
  );
CREATE POLICY connections_create_request
  ON public.connections FOR INSERT TO authenticated
  WITH CHECK (
    requester_id = (SELECT auth.uid())
    AND addressee_id <> (SELECT auth.uid())
    AND status = 'pending'
  );
CREATE POLICY connections_recipient_accepts
  ON public.connections FOR UPDATE TO authenticated
  USING (
    addressee_id = (SELECT auth.uid())
    AND status = 'pending'
  )
  WITH CHECK (
    addressee_id = (SELECT auth.uid())
    AND status = 'accepted'
  );
CREATE POLICY connections_remove_participating_user
  ON public.connections FOR DELETE TO authenticated
  USING (
    requester_id = (SELECT auth.uid())
    OR addressee_id = (SELECT auth.uid())
  );

-- Messages: send only to an accepted connection; recipients can read/update
-- read_at while the connection remains accepted; senders can read/delete theirs.
CREATE POLICY messages_read_sender_or_connected_recipient
  ON public.messages FOR SELECT TO authenticated
  USING (
    sender_id = (SELECT auth.uid())
    OR (
      recipient_id = (SELECT auth.uid())
      AND private.are_users_connected((SELECT auth.uid()), sender_id)
    )
  );
CREATE POLICY messages_send_to_accepted_connection
  ON public.messages FOR INSERT TO authenticated
  WITH CHECK (
    sender_id = (SELECT auth.uid())
    AND private.are_users_connected((SELECT auth.uid()), recipient_id)
  );
CREATE POLICY messages_recipient_marks_read
  ON public.messages FOR UPDATE TO authenticated
  USING (
    recipient_id = (SELECT auth.uid())
    AND private.are_users_connected((SELECT auth.uid()), sender_id)
  )
  WITH CHECK (
    recipient_id = (SELECT auth.uid())
    AND private.are_users_connected((SELECT auth.uid()), sender_id)
  );
CREATE POLICY messages_sender_deletes_own
  ON public.messages FOR DELETE TO authenticated
  USING (sender_id = (SELECT auth.uid()));

-- Locations: a user controls their own row and sharing switch. Accepted
-- connections can read it only when is_sharing is true.
CREATE POLICY locations_read_owner_or_shared_connection
  ON public.locations FOR SELECT TO authenticated
  USING (
    user_id = (SELECT auth.uid())
    OR (
      is_sharing
      AND private.are_users_connected((SELECT auth.uid()), user_id)
    )
  );
CREATE POLICY locations_insert_self
  ON public.locations FOR INSERT TO authenticated
  WITH CHECK (user_id = (SELECT auth.uid()));
CREATE POLICY locations_update_self
  ON public.locations FOR UPDATE TO authenticated
  USING (user_id = (SELECT auth.uid()))
  WITH CHECK (user_id = (SELECT auth.uid()));
CREATE POLICY locations_delete_self
  ON public.locations FOR DELETE TO authenticated
  USING (user_id = (SELECT auth.uid()));

-- Mission definitions are read-only to users; writes should use an admin or
-- trusted server-side service role.
CREATE POLICY missions_read_active
  ON public.missions FOR SELECT TO authenticated
  USING (is_active);

-- Users manage their own progress; accepted connections may read progress.
CREATE POLICY user_missions_read_self_or_connection
  ON public.user_missions FOR SELECT TO authenticated
  USING (
    user_id = (SELECT auth.uid())
    OR private.are_users_connected((SELECT auth.uid()), user_id)
  );
CREATE POLICY user_missions_insert_self
  ON public.user_missions FOR INSERT TO authenticated
  WITH CHECK (
    user_id = (SELECT auth.uid())
    AND EXISTS (
      SELECT 1
      FROM public.missions AS mission
      WHERE mission.id = user_missions.mission_id
        AND mission.is_active
    )
  );
CREATE POLICY user_missions_update_self
  ON public.user_missions FOR UPDATE TO authenticated
  USING (user_id = (SELECT auth.uid()))
  WITH CHECK (user_id = (SELECT auth.uid()));
CREATE POLICY user_missions_delete_self
  ON public.user_missions FOR DELETE TO authenticated
  USING (user_id = (SELECT auth.uid()));

COMMIT;
