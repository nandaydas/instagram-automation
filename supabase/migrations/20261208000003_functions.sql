-- ============================================================================
-- SocialFlow — Migration 00003: Database Helper RPC Functions
-- ============================================================================

CREATE OR REPLACE FUNCTION public.increment_tracked_link_click(
  p_short_code text,
  p_referer text DEFAULT NULL,
  p_user_agent_hash text DEFAULT NULL
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_link public.tracked_links%ROWTYPE;
BEGIN
  SELECT * INTO v_link
  FROM public.tracked_links
  WHERE short_code = p_short_code AND is_active = true
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  UPDATE public.tracked_links
  SET click_count = click_count + 1
  WHERE id = v_link.id;

  INSERT INTO public.link_clicks (workspace_id, tracked_link_id, automation_id, referer, user_agent_hash, is_demo)
  VALUES (v_link.workspace_id, v_link.id, v_link.automation_id, p_referer, p_user_agent_hash, false);

  RETURN v_link.destination_url;
END;
$$;

CREATE OR REPLACE FUNCTION public.invite_workspace_member_by_email(
  p_workspace_id uuid,
  p_email text,
  p_role text DEFAULT 'editor'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_target_user_id uuid;
  v_caller_id uuid := (select auth.uid());
BEGIN
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF NOT private.has_workspace_role(p_workspace_id, ARRAY['owner', 'admin']) THEN
    RAISE EXCEPTION 'Only workspace owners or admins can invite members';
  END IF;

  IF p_role NOT IN ('admin', 'editor', 'viewer') THEN
    RAISE EXCEPTION 'Invalid role specified';
  END IF;

  SELECT id INTO v_target_user_id
  FROM public.profiles
  WHERE lower(email) = lower(trim(p_email))
  LIMIT 1;

  IF v_target_user_id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'No SocialFlow account found for that email address.');
  END IF;

  INSERT INTO public.workspace_members (workspace_id, user_id, role, invited_by)
  VALUES (p_workspace_id, v_target_user_id, p_role, v_caller_id)
  ON CONFLICT (workspace_id, user_id) DO UPDATE SET role = EXCLUDED.role;

  INSERT INTO public.audit_logs (workspace_id, actor_user_id, action, resource_type, resource_id, metadata)
  VALUES (
    p_workspace_id,
    v_caller_id,
    'member.invited',
    'workspace_member',
    v_target_user_id::text,
    jsonb_build_object('email', lower(trim(p_email)), 'role', p_role)
  );

  RETURN jsonb_build_object('ok', true, 'user_id', v_target_user_id);
END;
$$;

REVOKE ALL ON FUNCTION public.increment_tracked_link_click(text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.increment_tracked_link_click(text, text, text) TO service_role;

REVOKE ALL ON FUNCTION public.invite_workspace_member_by_email(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.invite_workspace_member_by_email(uuid, text, text) TO authenticated, service_role;
