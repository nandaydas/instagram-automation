-- ============================================================================
-- SocialFlow — Migration 00001: Core Multi-Tenant Schema
-- Normalized PostgreSQL tables, constraints, indexes, and updated_at triggers
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- Non-exposed schema for internal security-definer helpers
CREATE SCHEMA IF NOT EXISTS private;

-- Generic updated_at trigger function
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

-- ============================================================================
-- 1. PROFILES & WORKSPACES (Multi-tenancy)
-- ============================================================================

CREATE TABLE public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email text NOT NULL,
  full_name text NOT NULL DEFAULT '',
  avatar_url text,
  default_workspace_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.workspaces (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (char_length(trim(name)) BETWEEN 2 AND 80),
  slug text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$'),
  owner_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  plan_tier text NOT NULL DEFAULT 'free' CHECK (plan_tier IN ('free', 'pro', 'agency')),
  settings jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.profiles
  ADD CONSTRAINT profiles_default_workspace_fk
  FOREIGN KEY (default_workspace_id) REFERENCES public.workspaces(id) ON DELETE SET NULL;

CREATE TABLE public.workspace_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  role text NOT NULL DEFAULT 'editor' CHECK (role IN ('owner', 'admin', 'editor', 'viewer')),
  invited_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  joined_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, user_id)
);

-- ============================================================================
-- 2. INSTAGRAM INTEGRATION & OAUTH
-- ============================================================================

CREATE TABLE public.oauth_states (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  state_token text NOT NULL UNIQUE,
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  redirect_uri text NOT NULL,
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.instagram_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  ig_user_id text NOT NULL,
  ig_scoped_id text,
  username text NOT NULL,
  name text,
  account_type text NOT NULL DEFAULT 'BUSINESS',
  profile_picture_url text,
  followers_count integer NOT NULL DEFAULT 0,
  media_count integer NOT NULL DEFAULT 0,
  scopes text[] NOT NULL DEFAULT ARRAY[]::text[],
  token_expires_at timestamptz,
  token_last_refreshed_at timestamptz,
  status text NOT NULL DEFAULT 'connected' CHECK (status IN ('connected', 'expiring', 'expired', 'disconnected')),
  webhook_subscribed boolean NOT NULL DEFAULT false,
  last_synced_at timestamptz,
  is_demo boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, ig_user_id)
);

-- Isolated secret storage: never exposed to anon or authenticated roles
CREATE TABLE public.instagram_account_secrets (
  instagram_account_id uuid PRIMARY KEY REFERENCES public.instagram_accounts(id) ON DELETE CASCADE,
  encrypted_access_token text NOT NULL,
  token_key_version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- ============================================================================
-- 3. AUTOMATIONS, VERSIONS, TRIGGERS & EXECUTIONS
-- ============================================================================

CREATE TABLE public.automations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  instagram_account_id uuid NOT NULL REFERENCES public.instagram_accounts(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(trim(name)) BETWEEN 1 AND 120),
  description text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'active', 'paused', 'archived')),
  trigger_type text NOT NULL CHECK (trigger_type IN (
    'post_comment',
    'reel_comment',
    'dm_received',
    'dm_keyword',
    'story_reply',
    'story_mention'
  )),
  simple_config jsonb NOT NULL DEFAULT '{}'::jsonb,
  published_version_id uuid,
  stats_executions integer NOT NULL DEFAULT 0,
  stats_success integer NOT NULL DEFAULT 0,
  stats_failures integer NOT NULL DEFAULT 0,
  is_demo boolean NOT NULL DEFAULT false,
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.automation_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  automation_id uuid NOT NULL REFERENCES public.automations(id) ON DELETE CASCADE,
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  version_number integer NOT NULL CHECK (version_number >= 1),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'archived')),
  nodes jsonb NOT NULL DEFAULT '[]'::jsonb,
  edges jsonb NOT NULL DEFAULT '[]'::jsonb,
  viewport jsonb NOT NULL DEFAULT '{"x":0,"y":0,"zoom":1}'::jsonb,
  validation_errors jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  published_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (automation_id, version_number)
);

ALTER TABLE public.automations
  ADD CONSTRAINT automations_published_version_fk
  FOREIGN KEY (published_version_id) REFERENCES public.automation_versions(id) ON DELETE SET NULL;

CREATE TABLE public.automation_triggers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  automation_id uuid NOT NULL REFERENCES public.automations(id) ON DELETE CASCADE,
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  instagram_account_id uuid NOT NULL REFERENCES public.instagram_accounts(id) ON DELETE CASCADE,
  trigger_type text NOT NULL CHECK (trigger_type IN (
    'post_comment',
    'reel_comment',
    'dm_received',
    'dm_keyword',
    'story_reply',
    'story_mention'
  )),
  match_mode text NOT NULL DEFAULT 'any' CHECK (match_mode IN ('any', 'all', 'exact', 'contains')),
  keywords text[] NOT NULL DEFAULT ARRAY[]::text[],
  excluded_keywords text[] NOT NULL DEFAULT ARRAY[]::text[],
  case_sensitive boolean NOT NULL DEFAULT false,
  target_media_id text,
  is_active boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (automation_id)
);

CREATE TABLE public.webhook_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid REFERENCES public.workspaces(id) ON DELETE CASCADE,
  instagram_account_id uuid REFERENCES public.instagram_accounts(id) ON DELETE CASCADE,
  ig_account_external_id text NOT NULL,
  event_type text NOT NULL CHECK (event_type IN (
    'comment_created',
    'dm_received',
    'story_reply',
    'story_mention',
    'unknown'
  )),
  external_event_id text,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  normalized_event jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'processing', 'processed', 'ignored', 'failed')),
  attempts integer NOT NULL DEFAULT 0,
  error_message text,
  received_at timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz,
  is_demo boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX webhook_events_account_external_uidx
  ON public.webhook_events (instagram_account_id, external_event_id)
  WHERE external_event_id IS NOT NULL;

-- ============================================================================
-- 4. CONTACTS, TAGS, LEADS & CONVERSATIONS
-- ============================================================================

CREATE TABLE public.contacts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  instagram_account_id uuid NOT NULL REFERENCES public.instagram_accounts(id) ON DELETE CASCADE,
  ig_user_id text NOT NULL,
  username text,
  display_name text,
  profile_pic_url text,
  email text,
  phone text,
  notes text NOT NULL DEFAULT '',
  custom_fields jsonb NOT NULL DEFAULT '{}'::jsonb,
  source_automation_id uuid REFERENCES public.automations(id) ON DELETE SET NULL,
  first_interaction_at timestamptz NOT NULL DEFAULT now(),
  last_interaction_at timestamptz NOT NULL DEFAULT now(),
  is_demo boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, instagram_account_id, ig_user_id)
);

CREATE TABLE public.tags (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(trim(name)) BETWEEN 1 AND 50),
  color text NOT NULL DEFAULT '#6366f1',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, name)
);

CREATE TABLE public.contact_tags (
  contact_id uuid NOT NULL REFERENCES public.contacts(id) ON DELETE CASCADE,
  tag_id uuid NOT NULL REFERENCES public.tags(id) ON DELETE CASCADE,
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (contact_id, tag_id)
);

CREATE TABLE public.leads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  contact_id uuid NOT NULL REFERENCES public.contacts(id) ON DELETE CASCADE,
  automation_id uuid REFERENCES public.automations(id) ON DELETE SET NULL,
  email text,
  phone text,
  full_name text,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  captured_at timestamptz NOT NULL DEFAULT now(),
  is_demo boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.conversations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  instagram_account_id uuid NOT NULL REFERENCES public.instagram_accounts(id) ON DELETE CASCADE,
  contact_id uuid NOT NULL REFERENCES public.contacts(id) ON DELETE CASCADE,
  last_message_preview text NOT NULL DEFAULT '',
  last_message_at timestamptz NOT NULL DEFAULT now(),
  unread_count integer NOT NULL DEFAULT 0 CHECK (unread_count >= 0),
  window_expires_at timestamptz,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved', 'archived')),
  is_demo boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, instagram_account_id, contact_id)
);

CREATE TABLE public.conversation_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  conversation_id uuid NOT NULL REFERENCES public.conversations(id) ON DELETE CASCADE,
  external_message_id text,
  direction text NOT NULL CHECK (direction IN ('inbound', 'outbound')),
  message_type text NOT NULL DEFAULT 'text' CHECK (message_type IN (
    'text',
    'private_reply',
    'comment_reply',
    'story_reply',
    'story_mention',
    'media'
  )),
  body text NOT NULL DEFAULT '',
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  automation_id uuid REFERENCES public.automations(id) ON DELETE SET NULL,
  sent_by_user_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'sent' CHECK (status IN ('queued', 'sent', 'delivered', 'failed')),
  sent_at timestamptz NOT NULL DEFAULT now(),
  is_demo boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.automation_executions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  automation_id uuid NOT NULL REFERENCES public.automations(id) ON DELETE CASCADE,
  automation_version_id uuid REFERENCES public.automation_versions(id) ON DELETE SET NULL,
  webhook_event_id uuid REFERENCES public.webhook_events(id) ON DELETE SET NULL,
  instagram_account_id uuid NOT NULL REFERENCES public.instagram_accounts(id) ON DELETE CASCADE,
  contact_id uuid REFERENCES public.contacts(id) ON DELETE SET NULL,
  trigger_type text NOT NULL,
  external_target_id text,
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'running', 'succeeded', 'skipped', 'failed')),
  actions_taken jsonb NOT NULL DEFAULT '[]'::jsonb,
  error_code text,
  error_message text,
  duration_ms integer,
  is_demo boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Enforce Meta's one-shot private reply per comment_id for successful executions
CREATE UNIQUE INDEX automation_executions_comment_oneshot_uidx
  ON public.automation_executions (instagram_account_id, external_target_id)
  WHERE trigger_type IN ('post_comment', 'reel_comment')
    AND status = 'succeeded'
    AND external_target_id IS NOT NULL;

-- ============================================================================
-- 5. TRACKED LINKS, AI, NOTIFICATIONS & AUDIT LOGS
-- ============================================================================

CREATE TABLE public.tracked_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  automation_id uuid REFERENCES public.automations(id) ON DELETE SET NULL,
  short_code text NOT NULL UNIQUE CHECK (char_length(short_code) BETWEEN 4 AND 32),
  destination_url text NOT NULL CHECK (destination_url ~* '^https?://'),
  title text NOT NULL DEFAULT '',
  click_count integer NOT NULL DEFAULT 0 CHECK (click_count >= 0),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.link_clicks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  tracked_link_id uuid NOT NULL REFERENCES public.tracked_links(id) ON DELETE CASCADE,
  automation_id uuid REFERENCES public.automations(id) ON DELETE SET NULL,
  contact_id uuid REFERENCES public.contacts(id) ON DELETE SET NULL,
  referer text,
  user_agent_hash text,
  clicked_at timestamptz NOT NULL DEFAULT now(),
  is_demo boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.ai_settings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL UNIQUE REFERENCES public.workspaces(id) ON DELETE CASCADE,
  enabled boolean NOT NULL DEFAULT false,
  provider text NOT NULL DEFAULT 'gemini' CHECK (provider IN ('gemini')),
  model text NOT NULL DEFAULT 'gemini-3.5-flash-lite',
  tone text NOT NULL DEFAULT 'friendly' CHECK (tone IN ('professional', 'friendly', 'concise', 'playful')),
  system_instructions text NOT NULL DEFAULT '',
  fallback_message text NOT NULL DEFAULT 'Thanks for reaching out! A team member will reply shortly.',
  max_context_messages integer NOT NULL DEFAULT 6 CHECK (max_context_messages BETWEEN 1 AND 20),
  updated_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.ai_knowledge (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  title text NOT NULL CHECK (char_length(trim(title)) BETWEEN 1 AND 120),
  category text NOT NULL DEFAULT 'faq' CHECK (category IN ('faq', 'product', 'policy', 'general')),
  content text NOT NULL CHECK (char_length(trim(content)) BETWEEN 1 AND 8000),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  user_id uuid REFERENCES public.profiles(id) ON DELETE CASCADE,
  type text NOT NULL CHECK (type IN ('token_expiring', 'automation_failed', 'lead_captured', 'system')),
  title text NOT NULL,
  message text NOT NULL,
  read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  actor_user_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  action text NOT NULL,
  resource_type text NOT NULL,
  resource_id text,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- ============================================================================
-- 6. PERFORMANCE INDEXES
-- ============================================================================

CREATE INDEX workspace_members_user_idx ON public.workspace_members (user_id);
CREATE INDEX workspace_members_ws_idx ON public.workspace_members (workspace_id);
CREATE INDEX instagram_accounts_ws_idx ON public.instagram_accounts (workspace_id);
CREATE INDEX instagram_accounts_ig_user_idx ON public.instagram_accounts (ig_user_id);
CREATE INDEX automations_ws_status_idx ON public.automations (workspace_id, status);
CREATE INDEX automation_versions_auto_idx ON public.automation_versions (automation_id, version_number DESC);
CREATE INDEX automation_triggers_lookup_idx ON public.automation_triggers (instagram_account_id, trigger_type, is_active);
CREATE INDEX automation_triggers_keywords_gin ON public.automation_triggers USING GIN (keywords);
CREATE INDEX webhook_events_pending_idx ON public.webhook_events (status, received_at) WHERE status IN ('pending', 'failed');
CREATE INDEX webhook_events_ws_idx ON public.webhook_events (workspace_id, received_at DESC);
CREATE INDEX automation_executions_ws_idx ON public.automation_executions (workspace_id, created_at DESC);
CREATE INDEX automation_executions_auto_idx ON public.automation_executions (automation_id, created_at DESC);
CREATE INDEX contacts_ws_idx ON public.contacts (workspace_id, last_interaction_at DESC);
CREATE INDEX leads_ws_idx ON public.leads (workspace_id, captured_at DESC);
CREATE INDEX conversations_ws_idx ON public.conversations (workspace_id, last_message_at DESC);
CREATE INDEX conversation_messages_conv_idx ON public.conversation_messages (conversation_id, sent_at ASC);
CREATE INDEX link_clicks_ws_idx ON public.link_clicks (workspace_id, clicked_at DESC);
CREATE INDEX ai_knowledge_ws_idx ON public.ai_knowledge (workspace_id, is_active);
CREATE INDEX notifications_ws_idx ON public.notifications (workspace_id, created_at DESC);
CREATE INDEX audit_logs_ws_idx ON public.audit_logs (workspace_id, created_at DESC);

-- ============================================================================
-- 7. UPDATED_AT TRIGGERS
-- ============================================================================

CREATE TRIGGER set_profiles_updated_at BEFORE UPDATE ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER set_workspaces_updated_at BEFORE UPDATE ON public.workspaces FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER set_workspace_members_updated_at BEFORE UPDATE ON public.workspace_members FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER set_instagram_accounts_updated_at BEFORE UPDATE ON public.instagram_accounts FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER set_instagram_account_secrets_updated_at BEFORE UPDATE ON public.instagram_account_secrets FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER set_automations_updated_at BEFORE UPDATE ON public.automations FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER set_automation_versions_updated_at BEFORE UPDATE ON public.automation_versions FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER set_automation_triggers_updated_at BEFORE UPDATE ON public.automation_triggers FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER set_webhook_events_updated_at BEFORE UPDATE ON public.webhook_events FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER set_contacts_updated_at BEFORE UPDATE ON public.contacts FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER set_tags_updated_at BEFORE UPDATE ON public.tags FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER set_leads_updated_at BEFORE UPDATE ON public.leads FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER set_conversations_updated_at BEFORE UPDATE ON public.conversations FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER set_conversation_messages_updated_at BEFORE UPDATE ON public.conversation_messages FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER set_automation_executions_updated_at BEFORE UPDATE ON public.automation_executions FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER set_tracked_links_updated_at BEFORE UPDATE ON public.tracked_links FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER set_ai_settings_updated_at BEFORE UPDATE ON public.ai_settings FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER set_ai_knowledge_updated_at BEFORE UPDATE ON public.ai_knowledge FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER set_notifications_updated_at BEFORE UPDATE ON public.notifications FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
