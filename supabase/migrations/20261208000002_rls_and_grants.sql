-- ============================================================================
-- SocialFlow — Migration 00002: Auth Sync, Workspace Helpers, Grants & RLS
-- Follows Supabase 2026 Security Checklist:
--   * Explicit GRANTs for authenticated/service_role (no implicit auto-grants)
--   * RLS enabled on ALL tables in public schema
--   * (select auth.uid()) initplan optimization
--   * SECURITY DEFINER helpers isolated in non-exposed private schema
--   * UPDATE policies always specify both USING and WITH CHECK
-- ============================================================================

-- 1. Auth -> Profiles Sync Trigger
CREATE OR REPLACE FUNCTION private.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  INSERT INTO public.profiles (id, email, full_name, avatar_url)
  VALUES (
    NEW.id,
    COALESCE(NEW.email, ''),
    COALESCE(NEW.raw_user_meta_data ->> 'full_name', ''),
    NEW.raw_user_meta_data ->> 'avatar_url'
  )
  ON CONFLICT (id) DO UPDATE
    SET email = EXCLUDED.email,
        full_name = CASE
          WHEN public.profiles.full_name = '' THEN EXCLUDED.full_name
          ELSE public.profiles.full_name
        END;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION private.handle_new_user();

-- 2. Workspace Creation Trigger: auto-add owner membership + default AI settings
CREATE OR REPLACE FUNCTION private.handle_new_workspace()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  INSERT INTO public.workspace_members (workspace_id, user_id, role, invited_by)
  VALUES (NEW.id, NEW.owner_id, 'owner', NEW.owner_id)
  ON CONFLICT (workspace_id, user_id) DO NOTHING;

  INSERT INTO public.ai_settings (workspace_id, enabled, updated_by)
  VALUES (NEW.id, false, NEW.owner_id)
  ON CONFLICT (workspace_id) DO NOTHING;

  UPDATE public.profiles
  SET default_workspace_id = NEW.id
  WHERE id = NEW.owner_id AND default_workspace_id IS NULL;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_workspace_created ON public.workspaces;
CREATE TRIGGER on_workspace_created
  AFTER INSERT ON public.workspaces
  FOR EACH ROW
  EXECUTE FUNCTION private.handle_new_workspace();

-- 3. Membership Helper Functions in private schema
CREATE OR REPLACE FUNCTION private.is_workspace_member(target_workspace_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.workspace_members wm
    WHERE wm.workspace_id = target_workspace_id
      AND wm.user_id = (select auth.uid())
  );
$$;

CREATE OR REPLACE FUNCTION private.has_workspace_role(target_workspace_id uuid, allowed_roles text[])
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.workspace_members wm
    WHERE wm.workspace_id = target_workspace_id
      AND wm.user_id = (select auth.uid())
      AND wm.role = ANY(allowed_roles)
  );
$$;

GRANT USAGE ON SCHEMA private TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.is_workspace_member(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.has_workspace_role(uuid, text[]) TO authenticated, service_role;

-- 4. Explicit Table Privileges (Revoke anon/public, grant least privilege)
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon, authenticated;

GRANT SELECT, UPDATE ON public.profiles TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.workspaces TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.workspace_members TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.instagram_accounts TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.automations TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.automation_versions TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.automation_triggers TO authenticated;
GRANT SELECT, INSERT ON public.webhook_events TO authenticated;
GRANT SELECT, INSERT ON public.automation_executions TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.contacts TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.tags TO authenticated;
GRANT SELECT, INSERT, DELETE ON public.contact_tags TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.leads TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.conversations TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.conversation_messages TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.tracked_links TO authenticated;
GRANT SELECT, INSERT ON public.link_clicks TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.ai_settings TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.ai_knowledge TO authenticated;
GRANT SELECT, UPDATE, DELETE ON public.notifications TO authenticated;
GRANT SELECT, INSERT ON public.audit_logs TO authenticated;

-- Service role retains full access for Edge Functions (oauth_states & instagram_account_secrets stay service_role-only)
GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;

-- 5. Enable RLS on every public table
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.workspaces ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.workspace_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.oauth_states ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.instagram_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.instagram_account_secrets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.automations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.automation_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.automation_triggers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.webhook_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.automation_executions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.contacts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tags ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.contact_tags ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.leads ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.conversation_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tracked_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.link_clicks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_knowledge ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

-- ============================================================================
-- 6. RLS POLICIES
-- ============================================================================

-- PROFILES: user owns their row; workspace co-members can read basic member profiles
CREATE POLICY "profiles_select_self_or_coworker"
  ON public.profiles FOR SELECT TO authenticated
  USING (
    id = (select auth.uid())
    OR EXISTS (
      SELECT 1
      FROM public.workspace_members wm_self
      JOIN public.workspace_members wm_other ON wm_self.workspace_id = wm_other.workspace_id
      WHERE wm_self.user_id = (select auth.uid())
        AND wm_other.user_id = public.profiles.id
    )
  );

CREATE POLICY "profiles_update_self"
  ON public.profiles FOR UPDATE TO authenticated
  USING (id = (select auth.uid()))
  WITH CHECK (id = (select auth.uid()));

-- WORKSPACES
CREATE POLICY "workspaces_select_member"
  ON public.workspaces FOR SELECT TO authenticated
  USING (owner_id = (select auth.uid()) OR private.is_workspace_member(id));

CREATE POLICY "workspaces_insert_authenticated"
  ON public.workspaces FOR INSERT TO authenticated
  WITH CHECK (owner_id = (select auth.uid()));

CREATE POLICY "workspaces_update_admin"
  ON public.workspaces FOR UPDATE TO authenticated
  USING (private.has_workspace_role(id, ARRAY['owner', 'admin']))
  WITH CHECK (private.has_workspace_role(id, ARRAY['owner', 'admin']));

CREATE POLICY "workspaces_delete_owner"
  ON public.workspaces FOR DELETE TO authenticated
  USING (owner_id = (select auth.uid()));

-- WORKSPACE MEMBERS
CREATE POLICY "workspace_members_select_member"
  ON public.workspace_members FOR SELECT TO authenticated
  USING (private.is_workspace_member(workspace_id));

CREATE POLICY "workspace_members_insert_admin"
  ON public.workspace_members FOR INSERT TO authenticated
  WITH CHECK (private.has_workspace_role(workspace_id, ARRAY['owner', 'admin']));

CREATE POLICY "workspace_members_update_admin"
  ON public.workspace_members FOR UPDATE TO authenticated
  USING (private.has_workspace_role(workspace_id, ARRAY['owner', 'admin']))
  WITH CHECK (private.has_workspace_role(workspace_id, ARRAY['owner', 'admin']));

CREATE POLICY "workspace_members_delete_admin_or_self"
  ON public.workspace_members FOR DELETE TO authenticated
  USING (
    private.has_workspace_role(workspace_id, ARRAY['owner', 'admin'])
    OR user_id = (select auth.uid())
  );

-- OAUTH STATES & INSTAGRAM ACCOUNT SECRETS: service_role only (no policies for authenticated/anon)

-- INSTAGRAM ACCOUNTS
CREATE POLICY "instagram_accounts_select_member"
  ON public.instagram_accounts FOR SELECT TO authenticated
  USING (private.is_workspace_member(workspace_id));

CREATE POLICY "instagram_accounts_insert_admin"
  ON public.instagram_accounts FOR INSERT TO authenticated
  WITH CHECK (private.has_workspace_role(workspace_id, ARRAY['owner', 'admin']) AND is_demo = true);

CREATE POLICY "instagram_accounts_update_admin"
  ON public.instagram_accounts FOR UPDATE TO authenticated
  USING (private.has_workspace_role(workspace_id, ARRAY['owner', 'admin']))
  WITH CHECK (private.has_workspace_role(workspace_id, ARRAY['owner', 'admin']));

CREATE POLICY "instagram_accounts_delete_admin"
  ON public.instagram_accounts FOR DELETE TO authenticated
  USING (private.has_workspace_role(workspace_id, ARRAY['owner', 'admin']));

-- AUTOMATIONS
CREATE POLICY "automations_select_member"
  ON public.automations FOR SELECT TO authenticated
  USING (private.is_workspace_member(workspace_id));

CREATE POLICY "automations_insert_editor"
  ON public.automations FOR INSERT TO authenticated
  WITH CHECK (private.has_workspace_role(workspace_id, ARRAY['owner', 'admin', 'editor']));

CREATE POLICY "automations_update_editor"
  ON public.automations FOR UPDATE TO authenticated
  USING (private.has_workspace_role(workspace_id, ARRAY['owner', 'admin', 'editor']))
  WITH CHECK (private.has_workspace_role(workspace_id, ARRAY['owner', 'admin', 'editor']));

CREATE POLICY "automations_delete_editor"
  ON public.automations FOR DELETE TO authenticated
  USING (private.has_workspace_role(workspace_id, ARRAY['owner', 'admin', 'editor']));

-- AUTOMATION VERSIONS
CREATE POLICY "automation_versions_select_member"
  ON public.automation_versions FOR SELECT TO authenticated
  USING (private.is_workspace_member(workspace_id));

CREATE POLICY "automation_versions_insert_editor"
  ON public.automation_versions FOR INSERT TO authenticated
  WITH CHECK (private.has_workspace_role(workspace_id, ARRAY['owner', 'admin', 'editor']));

CREATE POLICY "automation_versions_update_editor"
  ON public.automation_versions FOR UPDATE TO authenticated
  USING (private.has_workspace_role(workspace_id, ARRAY['owner', 'admin', 'editor']))
  WITH CHECK (private.has_workspace_role(workspace_id, ARRAY['owner', 'admin', 'editor']));

CREATE POLICY "automation_versions_delete_editor"
  ON public.automation_versions FOR DELETE TO authenticated
  USING (private.has_workspace_role(workspace_id, ARRAY['owner', 'admin', 'editor']));

-- AUTOMATION TRIGGERS
CREATE POLICY "automation_triggers_select_member"
  ON public.automation_triggers FOR SELECT TO authenticated
  USING (private.is_workspace_member(workspace_id));

CREATE POLICY "automation_triggers_insert_editor"
  ON public.automation_triggers FOR INSERT TO authenticated
  WITH CHECK (private.has_workspace_role(workspace_id, ARRAY['owner', 'admin', 'editor']));

CREATE POLICY "automation_triggers_update_editor"
  ON public.automation_triggers FOR UPDATE TO authenticated
  USING (private.has_workspace_role(workspace_id, ARRAY['owner', 'admin', 'editor']))
  WITH CHECK (private.has_workspace_role(workspace_id, ARRAY['owner', 'admin', 'editor']));

CREATE POLICY "automation_triggers_delete_editor"
  ON public.automation_triggers FOR DELETE TO authenticated
  USING (private.has_workspace_role(workspace_id, ARRAY['owner', 'admin', 'editor']));

-- WEBHOOK EVENTS (read for members; demo-only insert from authenticated)
CREATE POLICY "webhook_events_select_member"
  ON public.webhook_events FOR SELECT TO authenticated
  USING (workspace_id IS NOT NULL AND private.is_workspace_member(workspace_id));

CREATE POLICY "webhook_events_insert_demo_editor"
  ON public.webhook_events FOR INSERT TO authenticated
  WITH CHECK (
    is_demo = true
    AND workspace_id IS NOT NULL
    AND private.has_workspace_role(workspace_id, ARRAY['owner', 'admin', 'editor'])
  );

-- AUTOMATION EXECUTIONS (read for members; demo-only insert from authenticated)
CREATE POLICY "automation_executions_select_member"
  ON public.automation_executions FOR SELECT TO authenticated
  USING (private.is_workspace_member(workspace_id));

CREATE POLICY "automation_executions_insert_demo_editor"
  ON public.automation_executions FOR INSERT TO authenticated
  WITH CHECK (
    is_demo = true
    AND private.has_workspace_role(workspace_id, ARRAY['owner', 'admin', 'editor'])
  );

-- CONTACTS
CREATE POLICY "contacts_select_member"
  ON public.contacts FOR SELECT TO authenticated
  USING (private.is_workspace_member(workspace_id));

CREATE POLICY "contacts_insert_editor"
  ON public.contacts FOR INSERT TO authenticated
  WITH CHECK (private.has_workspace_role(workspace_id, ARRAY['owner', 'admin', 'editor']));

CREATE POLICY "contacts_update_editor"
  ON public.contacts FOR UPDATE TO authenticated
  USING (private.has_workspace_role(workspace_id, ARRAY['owner', 'admin', 'editor']))
  WITH CHECK (private.has_workspace_role(workspace_id, ARRAY['owner', 'admin', 'editor']));

CREATE POLICY "contacts_delete_admin"
  ON public.contacts FOR DELETE TO authenticated
  USING (private.has_workspace_role(workspace_id, ARRAY['owner', 'admin']));

-- TAGS
CREATE POLICY "tags_select_member"
  ON public.tags FOR SELECT TO authenticated
  USING (private.is_workspace_member(workspace_id));

CREATE POLICY "tags_insert_editor"
  ON public.tags FOR INSERT TO authenticated
  WITH CHECK (private.has_workspace_role(workspace_id, ARRAY['owner', 'admin', 'editor']));

CREATE POLICY "tags_update_editor"
  ON public.tags FOR UPDATE TO authenticated
  USING (private.has_workspace_role(workspace_id, ARRAY['owner', 'admin', 'editor']))
  WITH CHECK (private.has_workspace_role(workspace_id, ARRAY['owner', 'admin', 'editor']));

CREATE POLICY "tags_delete_editor"
  ON public.tags FOR DELETE TO authenticated
  USING (private.has_workspace_role(workspace_id, ARRAY['owner', 'admin', 'editor']));

-- CONTACT TAGS
CREATE POLICY "contact_tags_select_member"
  ON public.contact_tags FOR SELECT TO authenticated
  USING (private.is_workspace_member(workspace_id));

CREATE POLICY "contact_tags_insert_editor"
  ON public.contact_tags FOR INSERT TO authenticated
  WITH CHECK (private.has_workspace_role(workspace_id, ARRAY['owner', 'admin', 'editor']));

CREATE POLICY "contact_tags_delete_editor"
  ON public.contact_tags FOR DELETE TO authenticated
  USING (private.has_workspace_role(workspace_id, ARRAY['owner', 'admin', 'editor']));

-- LEADS
CREATE POLICY "leads_select_member"
  ON public.leads FOR SELECT TO authenticated
  USING (private.is_workspace_member(workspace_id));

CREATE POLICY "leads_insert_editor"
  ON public.leads FOR INSERT TO authenticated
  WITH CHECK (private.has_workspace_role(workspace_id, ARRAY['owner', 'admin', 'editor']));

CREATE POLICY "leads_update_editor"
  ON public.leads FOR UPDATE TO authenticated
  USING (private.has_workspace_role(workspace_id, ARRAY['owner', 'admin', 'editor']))
  WITH CHECK (private.has_workspace_role(workspace_id, ARRAY['owner', 'admin', 'editor']));

CREATE POLICY "leads_delete_admin"
  ON public.leads FOR DELETE TO authenticated
  USING (private.has_workspace_role(workspace_id, ARRAY['owner', 'admin']));

-- CONVERSATIONS
CREATE POLICY "conversations_select_member"
  ON public.conversations FOR SELECT TO authenticated
  USING (private.is_workspace_member(workspace_id));

CREATE POLICY "conversations_insert_editor"
  ON public.conversations FOR INSERT TO authenticated
  WITH CHECK (private.has_workspace_role(workspace_id, ARRAY['owner', 'admin', 'editor']));

CREATE POLICY "conversations_update_editor"
  ON public.conversations FOR UPDATE TO authenticated
  USING (private.has_workspace_role(workspace_id, ARRAY['owner', 'admin', 'editor']))
  WITH CHECK (private.has_workspace_role(workspace_id, ARRAY['owner', 'admin', 'editor']));

CREATE POLICY "conversations_delete_admin"
  ON public.conversations FOR DELETE TO authenticated
  USING (private.has_workspace_role(workspace_id, ARRAY['owner', 'admin']));

-- CONVERSATION MESSAGES
CREATE POLICY "conversation_messages_select_member"
  ON public.conversation_messages FOR SELECT TO authenticated
  USING (private.is_workspace_member(workspace_id));

CREATE POLICY "conversation_messages_insert_editor"
  ON public.conversation_messages FOR INSERT TO authenticated
  WITH CHECK (private.has_workspace_role(workspace_id, ARRAY['owner', 'admin', 'editor']));

CREATE POLICY "conversation_messages_update_editor"
  ON public.conversation_messages FOR UPDATE TO authenticated
  USING (private.has_workspace_role(workspace_id, ARRAY['owner', 'admin', 'editor']))
  WITH CHECK (private.has_workspace_role(workspace_id, ARRAY['owner', 'admin', 'editor']));

-- TRACKED LINKS
CREATE POLICY "tracked_links_select_member"
  ON public.tracked_links FOR SELECT TO authenticated
  USING (private.is_workspace_member(workspace_id));

CREATE POLICY "tracked_links_insert_editor"
  ON public.tracked_links FOR INSERT TO authenticated
  WITH CHECK (private.has_workspace_role(workspace_id, ARRAY['owner', 'admin', 'editor']));

CREATE POLICY "tracked_links_update_editor"
  ON public.tracked_links FOR UPDATE TO authenticated
  USING (private.has_workspace_role(workspace_id, ARRAY['owner', 'admin', 'editor']))
  WITH CHECK (private.has_workspace_role(workspace_id, ARRAY['owner', 'admin', 'editor']));

CREATE POLICY "tracked_links_delete_editor"
  ON public.tracked_links FOR DELETE TO authenticated
  USING (private.has_workspace_role(workspace_id, ARRAY['owner', 'admin', 'editor']));

-- LINK CLICKS
CREATE POLICY "link_clicks_select_member"
  ON public.link_clicks FOR SELECT TO authenticated
  USING (private.is_workspace_member(workspace_id));

CREATE POLICY "link_clicks_insert_demo_editor"
  ON public.link_clicks FOR INSERT TO authenticated
  WITH CHECK (is_demo = true AND private.has_workspace_role(workspace_id, ARRAY['owner', 'admin', 'editor']));

-- AI SETTINGS
CREATE POLICY "ai_settings_select_member"
  ON public.ai_settings FOR SELECT TO authenticated
  USING (private.is_workspace_member(workspace_id));

CREATE POLICY "ai_settings_insert_admin"
  ON public.ai_settings FOR INSERT TO authenticated
  WITH CHECK (private.has_workspace_role(workspace_id, ARRAY['owner', 'admin']));

CREATE POLICY "ai_settings_update_admin"
  ON public.ai_settings FOR UPDATE TO authenticated
  USING (private.has_workspace_role(workspace_id, ARRAY['owner', 'admin']))
  WITH CHECK (private.has_workspace_role(workspace_id, ARRAY['owner', 'admin']));

-- AI KNOWLEDGE
CREATE POLICY "ai_knowledge_select_member"
  ON public.ai_knowledge FOR SELECT TO authenticated
  USING (private.is_workspace_member(workspace_id));

CREATE POLICY "ai_knowledge_insert_editor"
  ON public.ai_knowledge FOR INSERT TO authenticated
  WITH CHECK (private.has_workspace_role(workspace_id, ARRAY['owner', 'admin', 'editor']));

CREATE POLICY "ai_knowledge_update_editor"
  ON public.ai_knowledge FOR UPDATE TO authenticated
  USING (private.has_workspace_role(workspace_id, ARRAY['owner', 'admin', 'editor']))
  WITH CHECK (private.has_workspace_role(workspace_id, ARRAY['owner', 'admin', 'editor']));

CREATE POLICY "ai_knowledge_delete_editor"
  ON public.ai_knowledge FOR DELETE TO authenticated
  USING (private.has_workspace_role(workspace_id, ARRAY['owner', 'admin', 'editor']));

-- NOTIFICATIONS
CREATE POLICY "notifications_select_member"
  ON public.notifications FOR SELECT TO authenticated
  USING (
    private.is_workspace_member(workspace_id)
    AND (user_id IS NULL OR user_id = (select auth.uid()))
  );

CREATE POLICY "notifications_update_member"
  ON public.notifications FOR UPDATE TO authenticated
  USING (
    private.is_workspace_member(workspace_id)
    AND (user_id IS NULL OR user_id = (select auth.uid()))
  )
  WITH CHECK (
    private.is_workspace_member(workspace_id)
    AND (user_id IS NULL OR user_id = (select auth.uid()))
  );

CREATE POLICY "notifications_delete_member"
  ON public.notifications FOR DELETE TO authenticated
  USING (
    private.is_workspace_member(workspace_id)
    AND (user_id IS NULL OR user_id = (select auth.uid()))
  );

-- AUDIT LOGS
CREATE POLICY "audit_logs_select_admin"
  ON public.audit_logs FOR SELECT TO authenticated
  USING (private.has_workspace_role(workspace_id, ARRAY['owner', 'admin']));

CREATE POLICY "audit_logs_insert_member"
  ON public.audit_logs FOR INSERT TO authenticated
  WITH CHECK (private.is_workspace_member(workspace_id));
