-- ============================================================================
-- SocialFlow — Migration 00005: Per-User 10-DM Hard Quota
-- Stores and atomically enforces a 10-DM hard limit per user across all
-- workspaces owned by that user. Mutated strictly via service_role RPCs.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.user_dm_quotas (
  user_id uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  dms_sent integer NOT NULL DEFAULT 0 CHECK (dms_sent >= 0),
  dm_limit integer NOT NULL DEFAULT 10 CHECK (dm_limit >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

DROP TRIGGER IF EXISTS trg_user_dm_quotas_updated_at ON public.user_dm_quotas;
CREATE TRIGGER trg_user_dm_quotas_updated_at
  BEFORE UPDATE ON public.user_dm_quotas
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.user_dm_quotas ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.user_dm_quotas FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.user_dm_quotas TO authenticated;
GRANT ALL ON public.user_dm_quotas TO service_role;

DROP POLICY IF EXISTS "user_dm_quotas_select_self" ON public.user_dm_quotas;
CREATE POLICY "user_dm_quotas_select_self"
  ON public.user_dm_quotas FOR SELECT TO authenticated
  USING (user_id = (select auth.uid()));

-- Automatically provision quota row whenever a profile is created
CREATE OR REPLACE FUNCTION private.handle_new_profile_quota()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  INSERT INTO public.user_dm_quotas (user_id, dms_sent, dm_limit)
  VALUES (NEW.id, 0, 10)
  ON CONFLICT (user_id) DO NOTHING;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_profile_created_quota ON public.profiles;
CREATE TRIGGER on_profile_created_quota
  AFTER INSERT ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION private.handle_new_profile_quota();

-- Backfill existing profiles with accurate outbound DM counts across owned workspaces
INSERT INTO public.user_dm_quotas (user_id, dms_sent, dm_limit)
SELECT
  p.id,
  COALESCE((
    SELECT COUNT(*)::integer
    FROM public.conversation_messages cm
    JOIN public.workspaces w ON w.id = cm.workspace_id
    WHERE w.owner_id = p.id
      AND cm.direction = 'outbound'
  ), 0),
  10
FROM public.profiles p
ON CONFLICT (user_id) DO NOTHING;

-- Atomic server-side reservation (1 slot per DM attempt)
CREATE OR REPLACE FUNCTION public.consume_user_dm_quota(
  p_workspace_id uuid,
  p_fallback_user_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_owner_id uuid;
  v_quota public.user_dm_quotas%ROWTYPE;
BEGIN
  SELECT owner_id INTO v_owner_id
  FROM public.workspaces
  WHERE id = p_workspace_id;

  v_owner_id := COALESCE(v_owner_id, p_fallback_user_id);

  IF v_owner_id IS NULL THEN
    RETURN jsonb_build_object(
      'allowed', false,
      'reason', 'WORKSPACE_OWNER_NOT_FOUND',
      'dms_sent', 0,
      'dm_limit', 10
    );
  END IF;

  INSERT INTO public.user_dm_quotas (user_id, dms_sent, dm_limit)
  VALUES (v_owner_id, 0, 10)
  ON CONFLICT (user_id) DO NOTHING;

  UPDATE public.user_dm_quotas
  SET dms_sent = dms_sent + 1,
      updated_at = now()
  WHERE user_id = v_owner_id
    AND dms_sent < dm_limit
  RETURNING * INTO v_quota;

  IF FOUND THEN
    RETURN jsonb_build_object(
      'allowed', true,
      'user_id', v_owner_id,
      'dms_sent', v_quota.dms_sent,
      'dm_limit', v_quota.dm_limit
    );
  END IF;

  SELECT * INTO v_quota
  FROM public.user_dm_quotas
  WHERE user_id = v_owner_id;

  RETURN jsonb_build_object(
    'allowed', false,
    'reason', 'DM_HARD_LIMIT_REACHED',
    'user_id', v_owner_id,
    'dms_sent', COALESCE(v_quota.dms_sent, 10),
    'dm_limit', COALESCE(v_quota.dm_limit, 10)
  );
END;
$$;

-- Refund 1 reserved DM slot if Meta API rejects the send
CREATE OR REPLACE FUNCTION public.refund_user_dm_quota(
  p_user_id uuid
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF p_user_id IS NULL THEN
    RETURN;
  END IF;

  UPDATE public.user_dm_quotas
  SET dms_sent = GREATEST(0, dms_sent - 1),
      updated_at = now()
  WHERE user_id = p_user_id;
END;
$$;

REVOKE ALL ON FUNCTION public.consume_user_dm_quota(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.consume_user_dm_quota(uuid, uuid) TO service_role;

REVOKE ALL ON FUNCTION public.refund_user_dm_quota(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.refund_user_dm_quota(uuid) TO service_role;
