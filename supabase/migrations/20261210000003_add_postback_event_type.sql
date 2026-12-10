-- ============================================================================
-- SocialFlow — Migration 00007: Allow postback_received webhook events
-- Supports 2-step Opening DM postback button replies (Send me the link -> Final DM)
-- ============================================================================

ALTER TABLE public.webhook_events
  DROP CONSTRAINT IF EXISTS webhook_events_event_type_check;

ALTER TABLE public.webhook_events
  ADD CONSTRAINT webhook_events_event_type_check
  CHECK (event_type IN (
    'comment_created',
    'dm_received',
    'postback_received',
    'story_reply',
    'story_mention',
    'unknown'
  ));
