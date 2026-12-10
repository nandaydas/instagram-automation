-- ============================================================================
-- SocialFlow — Migration 00004: Remove Demo Mode for Live-Only Production
-- ============================================================================

-- 1. Purge any demo records if created
DELETE FROM public.link_clicks WHERE is_demo = true;
DELETE FROM public.automation_executions WHERE is_demo = true;
DELETE FROM public.conversation_messages WHERE is_demo = true;
DELETE FROM public.conversations WHERE is_demo = true;
DELETE FROM public.leads WHERE is_demo = true;
DELETE FROM public.contacts WHERE is_demo = true;
DELETE FROM public.webhook_events WHERE is_demo = true;
DELETE FROM public.automations WHERE is_demo = true;
DELETE FROM public.instagram_accounts WHERE is_demo = true;

-- 2. Drop demo-only client INSERT policies (production records are only created by Edge Functions)
DROP POLICY IF EXISTS "instagram_accounts_insert_admin" ON public.instagram_accounts;
DROP POLICY IF EXISTS "webhook_events_insert_demo_editor" ON public.webhook_events;
DROP POLICY IF EXISTS "automation_executions_insert_demo_editor" ON public.automation_executions;
DROP POLICY IF EXISTS "link_clicks_insert_demo_editor" ON public.link_clicks;

-- Revoke direct client INSERT on tables managed strictly by server Edge Functions
REVOKE INSERT ON public.instagram_accounts FROM authenticated;
REVOKE INSERT ON public.webhook_events FROM authenticated;
REVOKE INSERT ON public.automation_executions FROM authenticated;
REVOKE INSERT ON public.link_clicks FROM authenticated;

-- 3. Drop is_demo columns
ALTER TABLE public.instagram_accounts DROP COLUMN IF EXISTS is_demo;
ALTER TABLE public.automations DROP COLUMN IF EXISTS is_demo;
ALTER TABLE public.webhook_events DROP COLUMN IF EXISTS is_demo;
ALTER TABLE public.contacts DROP COLUMN IF EXISTS is_demo;
ALTER TABLE public.leads DROP COLUMN IF EXISTS is_demo;
ALTER TABLE public.conversations DROP COLUMN IF EXISTS is_demo;
ALTER TABLE public.conversation_messages DROP COLUMN IF EXISTS is_demo;
ALTER TABLE public.automation_executions DROP COLUMN IF EXISTS is_demo;
ALTER TABLE public.link_clicks DROP COLUMN IF EXISTS is_demo;

-- 4. Update tracked link click RPC without is_demo column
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

  INSERT INTO public.link_clicks (workspace_id, tracked_link_id, automation_id, referer, user_agent_hash)
  VALUES (v_link.workspace_id, v_link.id, v_link.automation_id, p_referer, p_user_agent_hash);

  RETURN v_link.destination_url;
END;
$$;
