-- ============================================================================
-- SocialFlow — Migration 00009: Increase Per-User Hard DM Limit to 100
-- ============================================================================

ALTER TABLE public.user_dm_quotas
  ALTER COLUMN dm_limit SET DEFAULT 100;

UPDATE public.user_dm_quotas
SET dm_limit = 100,
    updated_at = now()
WHERE dm_limit < 100;

CREATE OR REPLACE FUNCTION private.handle_new_profile_quota()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  INSERT INTO public.user_dm_quotas (user_id, dms_sent, dm_limit)
  VALUES (NEW.id, 0, 100)
  ON CONFLICT (user_id) DO NOTHING;
  RETURN NEW;
END;
$$;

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
      'dm_limit', 100
    );
  END IF;

  INSERT INTO public.user_dm_quotas (user_id, dms_sent, dm_limit)
  VALUES (v_owner_id, 0, 100)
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
    'dms_sent', COALESCE(v_quota.dms_sent, 100),
    'dm_limit', COALESCE(v_quota.dm_limit, 100)
  );
END;
$$;
