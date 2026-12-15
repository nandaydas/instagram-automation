-- ============================================================================
-- SocialFlow — Migration 00010: Server-Side Workspace Analytics Aggregation RPC
-- Removes the PostgREST 1,000-row cap from dashboard & analytics queries by
-- aggregating counts and daily buckets directly in PostgreSQL (SECURITY INVOKER).
-- ============================================================================

CREATE OR REPLACE FUNCTION public.get_workspace_analytics(
  p_workspace_id uuid,
  p_days integer DEFAULT 30,
  p_account_id uuid DEFAULT NULL,
  p_automation_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_days integer := GREATEST(1, COALESCE(p_days, 30));
  v_bucket_days integer := LEAST(GREATEST(1, COALESCE(p_days, 30)), 30);
  v_since timestamptz := now() - make_interval(days => v_days);
  v_earliest_date date := (now() AT TIME ZONE 'UTC')::date - (v_bucket_days - 1);
  v_latest_date date := (now() AT TIME ZONE 'UTC')::date;

  v_connected_accounts integer := 0;
  v_active_automations integer := 0;
  v_comments_processed integer := 0;
  v_private_replies_sent integer := 0;
  v_dms_sent integer := 0;
  v_incoming_messages integer := 0;
  v_conversations_count integer := 0;
  v_total_contacts integer := 0;
  v_contacts_before_window integer := 0;
  v_contacts_growth_in_window integer := 0;
  v_executions_total integer := 0;
  v_executions_succeeded integer := 0;
  v_executions_failed integer := 0;
  v_leads_captured integer := 0;
  v_link_clicks integer := 0;
  v_ctr numeric := 0;
  v_series jsonb := '[]'::jsonb;
BEGIN
  SELECT COUNT(*)::integer INTO v_connected_accounts
  FROM public.instagram_accounts
  WHERE workspace_id = p_workspace_id
    AND status <> 'disconnected';

  SELECT COUNT(*)::integer INTO v_active_automations
  FROM public.automations
  WHERE workspace_id = p_workspace_id
    AND status = 'active';

  SELECT COUNT(*)::integer INTO v_comments_processed
  FROM public.webhook_events
  WHERE workspace_id = p_workspace_id
    AND received_at >= v_since
    AND event_type = 'comment_created'
    AND (p_account_id IS NULL OR instagram_account_id = p_account_id);

  SELECT
    COUNT(*) FILTER (WHERE direction = 'outbound' AND message_type = 'private_reply')::integer,
    COUNT(*) FILTER (WHERE direction = 'outbound' AND message_type <> 'comment_reply')::integer,
    COUNT(*) FILTER (WHERE direction = 'inbound')::integer
  INTO v_private_replies_sent, v_dms_sent, v_incoming_messages
  FROM public.conversation_messages
  WHERE workspace_id = p_workspace_id
    AND sent_at >= v_since
    AND (p_automation_id IS NULL OR automation_id = p_automation_id);

  SELECT COUNT(*)::integer INTO v_conversations_count
  FROM public.conversations
  WHERE workspace_id = p_workspace_id
    AND (p_account_id IS NULL OR instagram_account_id = p_account_id);

  SELECT
    COUNT(*)::integer,
    COUNT(*) FILTER (WHERE (first_interaction_at AT TIME ZONE 'UTC')::date < v_earliest_date)::integer,
    COUNT(*) FILTER (WHERE (first_interaction_at AT TIME ZONE 'UTC')::date BETWEEN v_earliest_date AND v_latest_date)::integer
  INTO v_total_contacts, v_contacts_before_window, v_contacts_growth_in_window
  FROM public.contacts
  WHERE workspace_id = p_workspace_id
    AND (p_account_id IS NULL OR instagram_account_id = p_account_id);

  SELECT
    COUNT(*)::integer,
    COUNT(*) FILTER (WHERE status = 'succeeded')::integer,
    COUNT(*) FILTER (WHERE status = 'failed')::integer
  INTO v_executions_total, v_executions_succeeded, v_executions_failed
  FROM public.automation_executions
  WHERE workspace_id = p_workspace_id
    AND created_at >= v_since
    AND (p_account_id IS NULL OR instagram_account_id = p_account_id)
    AND (p_automation_id IS NULL OR automation_id = p_automation_id);

  SELECT COUNT(*)::integer INTO v_leads_captured
  FROM public.leads
  WHERE workspace_id = p_workspace_id
    AND captured_at >= v_since
    AND (p_automation_id IS NULL OR automation_id = p_automation_id);

  SELECT COUNT(*)::integer INTO v_link_clicks
  FROM public.link_clicks
  WHERE workspace_id = p_workspace_id
    AND clicked_at >= v_since
    AND (p_automation_id IS NULL OR automation_id = p_automation_id);

  IF v_dms_sent > 0 THEN
    v_ctr := ROUND((v_link_clicks::numeric / v_dms_sent::numeric) * 100.0, 1);
  END IF;

  WITH days AS (
    SELECT gs::date AS day_date
    FROM generate_series(v_earliest_date, v_latest_date, interval '1 day') AS gs
  ),
  exec_daily AS (
    SELECT
      (created_at AT TIME ZONE 'UTC')::date AS day_date,
      COUNT(*)::integer AS executions,
      COUNT(*) FILTER (WHERE status = 'succeeded')::integer AS succeeded,
      COUNT(*) FILTER (WHERE status = 'failed')::integer AS failed
    FROM public.automation_executions
    WHERE workspace_id = p_workspace_id
      AND (created_at AT TIME ZONE 'UTC')::date BETWEEN v_earliest_date AND v_latest_date
      AND (p_account_id IS NULL OR instagram_account_id = p_account_id)
      AND (p_automation_id IS NULL OR automation_id = p_automation_id)
    GROUP BY 1
  ),
  click_daily AS (
    SELECT
      (clicked_at AT TIME ZONE 'UTC')::date AS day_date,
      COUNT(*)::integer AS clicks
    FROM public.link_clicks
    WHERE workspace_id = p_workspace_id
      AND (clicked_at AT TIME ZONE 'UTC')::date BETWEEN v_earliest_date AND v_latest_date
      AND (p_automation_id IS NULL OR automation_id = p_automation_id)
    GROUP BY 1
  ),
  dm_daily AS (
    SELECT
      (sent_at AT TIME ZONE 'UTC')::date AS day_date,
      COUNT(*)::integer AS dms
    FROM public.conversation_messages
    WHERE workspace_id = p_workspace_id
      AND (sent_at AT TIME ZONE 'UTC')::date BETWEEN v_earliest_date AND v_latest_date
      AND direction = 'outbound'
      AND message_type <> 'comment_reply'
      AND (p_automation_id IS NULL OR automation_id = p_automation_id)
    GROUP BY 1
  ),
  contact_daily AS (
    SELECT
      (first_interaction_at AT TIME ZONE 'UTC')::date AS day_date,
      COUNT(*)::integer AS new_contacts
    FROM public.contacts
    WHERE workspace_id = p_workspace_id
      AND (first_interaction_at AT TIME ZONE 'UTC')::date BETWEEN v_earliest_date AND v_latest_date
      AND (p_account_id IS NULL OR instagram_account_id = p_account_id)
    GROUP BY 1
  ),
  combined AS (
    SELECT
      d.day_date,
      COALESCE(e.executions, 0) AS executions,
      COALESCE(e.succeeded, 0) AS succeeded,
      COALESCE(e.failed, 0) AS failed,
      COALESCE(cl.clicks, 0) AS clicks,
      COALESCE(dm.dms, 0) AS dms,
      COALESCE(co.new_contacts, 0) AS new_contacts,
      (v_contacts_before_window + SUM(COALESCE(co.new_contacts, 0)) OVER (ORDER BY d.day_date))::integer AS cumulative_contacts
    FROM days d
    LEFT JOIN exec_daily e ON e.day_date = d.day_date
    LEFT JOIN click_daily cl ON cl.day_date = d.day_date
    LEFT JOIN dm_daily dm ON dm.day_date = d.day_date
    LEFT JOIN contact_daily co ON co.day_date = d.day_date
    ORDER BY d.day_date
  )
  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'date', to_char(day_date, 'YYYY-MM-DD'),
        'executions', executions,
        'succeeded', succeeded,
        'failed', failed,
        'clicks', clicks,
        'dms', dms,
        'newContacts', new_contacts,
        'cumulativeContacts', cumulative_contacts
      )
      ORDER BY day_date
    ),
    '[]'::jsonb
  )
  INTO v_series
  FROM combined;

  RETURN jsonb_build_object(
    'connectedAccounts', v_connected_accounts,
    'activeAutomations', v_active_automations,
    'commentsProcessed', v_comments_processed,
    'privateRepliesSent', v_private_replies_sent,
    'dmsSent', v_dms_sent,
    'incomingMessages', v_incoming_messages,
    'conversationsCount', v_conversations_count,
    'totalContacts', v_total_contacts,
    'contactsGrowthInWindow', v_contacts_growth_in_window,
    'executionsTotal', v_executions_total,
    'executionsSucceeded', v_executions_succeeded,
    'executionsFailed', v_executions_failed,
    'leadsCaptured', v_leads_captured,
    'linkClicks', v_link_clicks,
    'clickThroughRate', v_ctr,
    'series', v_series
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_workspace_analytics(uuid, integer, uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_workspace_analytics(uuid, integer, uuid, uuid) TO authenticated, service_role;
