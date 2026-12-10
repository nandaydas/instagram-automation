-- ============================================================================
-- SocialFlow — Migration 00008: Storage Cleanup RPC (Free-Tier Optimization)
-- Prunes processed/ignored webhook_events past Meta's 7-day private reply
-- window (default 14 days) and expired oauth_states while keeping
-- automation_executions, contacts, conversations, and quotas intact.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.prune_old_webhook_events(
  p_retention_days integer DEFAULT 14
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_deleted_events integer := 0;
  v_deleted_states integer := 0;
  v_cutoff timestamptz := now() - make_interval(days => GREATEST(8, p_retention_days));
BEGIN
  DELETE FROM public.webhook_events
  WHERE status IN ('processed', 'ignored')
    AND received_at < v_cutoff;
  GET DIAGNOSTICS v_deleted_events = ROW_COUNT;

  DELETE FROM public.oauth_states
  WHERE expires_at < now() - interval '1 day';
  GET DIAGNOSTICS v_deleted_states = ROW_COUNT;

  RETURN jsonb_build_object(
    'deleted_webhook_events', v_deleted_events,
    'deleted_oauth_states', v_deleted_states
  );
END;
$$;

REVOKE ALL ON FUNCTION public.prune_old_webhook_events(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.prune_old_webhook_events(integer) TO service_role;
