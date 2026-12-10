# SocialFlow — Database Schema Documentation

All tables use `uuid` primary keys (`gen_random_uuid()`), `timestamptz` timestamps (`created_at`, `updated_at`), explicit foreign keys, targeted indexes, and **Row Level Security (RLS)** enabled on every table in `public`.

> Following Supabase Postgres best practices (2026):
> - Explicit `GRANT SELECT, INSERT, UPDATE, DELETE` statements on `public` tables for `authenticated` (and `service_role` where needed) — never relying on implicit auto-grants.
> - `(select auth.uid())` wrapped in subqueries inside RLS policies for per-statement query plan caching.
> - `SECURITY DEFINER` membership helper functions placed in a non-exposed `private` schema (or locked-down with `SET search_path = ''`) and never exposed as unguarded RPCs.
> - `UPDATE` policies always include both `USING` and `WITH CHECK`.

---

## 1. Core Identity & Multi-Tenancy

| Table | Purpose | Key Columns |
|---|---|---|
| `profiles` | Mirror of `auth.users` public user profile | `id (FK auth.users)`, `email`, `full_name`, `avatar_url`, `default_workspace_id` |
| `user_dm_quotas` | Per-user hard DM quota (`service_role` write-only) | `user_id (PK, FK profiles)`, `dms_sent`, `dm_limit` (default `100`), `updated_at` |
| `workspaces` | Tenant boundary for every customer resource | `id`, `name`, `slug (unique)`, `owner_id`, `plan_tier`, `settings (jsonb)` |
| `workspace_members` | RBAC join table (`owner`, `admin`, `editor`, `viewer`) | `id`, `workspace_id`, `user_id`, `role`, `invited_by`, `joined_at` |

---

## 2. Instagram Integration & OAuth

| Table | Purpose | Key Columns |
|---|---|---|
| `oauth_states` | CSRF-safe OAuth state tokens with 10-min TTL | `id`, `state_token (unique)`, `workspace_id`, `user_id`, `redirect_uri`, `expires_at`, `consumed_at` |
| `instagram_accounts` | Connected Instagram Professional accounts | `id`, `workspace_id`, `ig_user_id`, `ig_scoped_id`, `username`, `name`, `account_type`, `profile_picture_url`, `followers_count`, `media_count`, `scopes (text[])`, `token_expires_at`, `token_last_refreshed_at`, `status` (`connected`, `expiring`, `expired`, `disconnected`), `last_synced_at` |
| `instagram_account_secrets` | Isolated encrypted OAuth tokens (accessible ONLY by `service_role` / Edge Functions) | `instagram_account_id (PK, FK)`, `encrypted_access_token`, `token_key_version`, `updated_at` |

*Design Note*: Isolating `encrypted_access_token` in `instagram_account_secrets` (with zero `authenticated`/`anon` grants) guarantees that even a buggy frontend `SELECT *` on `instagram_accounts` can never leak encrypted tokens to the browser.

---

## 3. Automation Engine & Visual Workflow Builder

| Table | Purpose | Key Columns |
|---|---|---|
| `automations` | Top-level automation definition | `id`, `workspace_id`, `instagram_account_id`, `name`, `description`, `status` (`draft`, `active`, `paused`, `archived`), `trigger_type` (`post_comment`, `reel_comment`, `dm_received`, `dm_keyword`, `story_reply`, `story_mention`), `simple_config (jsonb)`, `published_version_id`, `stats_executions`, `stats_success`, `stats_failures` |
| `automation_versions` | Draft & published React Flow graph snapshots | `id`, `automation_id`, `workspace_id`, `version_number`, `status` (`draft`, `published`, `archived`), `nodes (jsonb)`, `edges (jsonb)`, `viewport (jsonb)`, `validation_errors (jsonb)`, `created_by` |
| `automation_triggers` | Normalized fast-lookup trigger index for incoming webhook matching | `id`, `automation_id`, `workspace_id`, `instagram_account_id`, `trigger_type`, `match_mode` (`any`, `all`, `exact`, `contains`), `keywords (text[])`, `excluded_keywords (text[])`, `case_sensitive`, `target_media_id`, `is_active` |
| `webhook_events` | Durable incoming Meta webhook queue + dedupe log | `id`, `workspace_id`, `instagram_account_id`, `ig_account_external_id`, `event_type`, `external_event_id`, `payload (jsonb)`, `normalized_event (jsonb)`, `status` (`pending`, `processing`, `processed`, `ignored`, `failed`), `attempts`, `error_message`, `processed_at` |
| `automation_executions` | Per-trigger execution audit trail & idempotency record | `id`, `workspace_id`, `automation_id`, `automation_version_id`, `webhook_event_id`, `instagram_account_id`, `contact_id`, `trigger_type`, `external_target_id` (`comment_id` or `mid`), `status` (`queued`, `running`, `succeeded`, `skipped`, `failed`), `actions_taken (jsonb)`, `error_code`, `error_message`, `duration_ms` |

---

## 4. Messaging, Inbox & Contacts CRM

| Table | Purpose | Key Columns |
|---|---|---|
| `contacts` | Instagram users who interacted with the workspace | `id`, `workspace_id`, `instagram_account_id`, `ig_user_id`, `username`, `display_name`, `profile_pic_url`, `email`, `phone`, `notes`, `custom_fields (jsonb)`, `source_automation_id`, `first_interaction_at`, `last_interaction_at` |
| `tags` | Workspace-scoped CRM tags | `id`, `workspace_id`, `name`, `color`, `created_at` |
| `contact_tags` | Many-to-many contact <-> tag assignments | `contact_id`, `tag_id`, `workspace_id`, `created_at` |
| `leads` | Captured lead records linked to contacts & source automations | `id`, `workspace_id`, `contact_id`, `automation_id`, `email`, `phone`, `full_name`, `metadata (jsonb)`, `captured_at` |
| `conversations` | 1:1 DM thread per `(instagram_account_id, contact_id)` | `id`, `workspace_id`, `instagram_account_id`, `contact_id`, `last_message_preview`, `last_message_at`, `unread_count`, `window_expires_at`, `status` (`open`, `resolved`, `archived`) |
| `conversation_messages` | Individual inbound/outbound DMs & private replies | `id`, `workspace_id`, `conversation_id`, `external_message_id`, `direction` (`inbound`, `outbound`), `message_type` (`text`, `private_reply`, `story_reply`, `story_mention`, `media`), `body`, `metadata (jsonb)`, `automation_id`, `sent_by_user_id`, `status` (`queued`, `sent`, `delivered`, `failed`), `sent_at` |

---

## 5. Tracked Links, AI Assistant, Notifications & Audit

| Table | Purpose | Key Columns |
|---|---|---|
| `tracked_links` | Short redirect links embedded in automated DMs | `id`, `workspace_id`, `automation_id`, `short_code (unique)`, `destination_url`, `title`, `click_count`, `is_active` |
| `link_clicks` | Click event records for CTR analytics | `id`, `workspace_id`, `tracked_link_id`, `automation_id`, `contact_id`, `referer`, `user_agent_hash`, `clicked_at` |
| `ai_settings` | Per-workspace Gemini AI configuration | `id`, `workspace_id (unique)`, `enabled`, `provider` (`gemini`), `model`, `tone` (`professional`, `friendly`, `concise`, `playful`), `system_instructions`, `fallback_message`, `max_context_messages`, `updated_by` |
| `ai_knowledge` | Business knowledge base & FAQ entries | `id`, `workspace_id`, `title`, `category` (`faq`, `product`, `policy`, `general`), `content`, `is_active` |
| `notifications` | In-app workspace alerts (token expiry, failed runs, new leads) | `id`, `workspace_id`, `user_id`, `type`, `title`, `message`, `read_at` |
| `audit_logs` | Security & compliance event log | `id`, `workspace_id`, `actor_user_id`, `action`, `resource_type`, `resource_id`, `metadata (jsonb)`, `created_at` |

---

## 6. Key Constraints & Indexes

- `webhook_events`: `UNIQUE (instagram_account_id, external_event_id)` where `external_event_id IS NOT NULL` — prevents duplicate Meta webhook delivery from running an automation twice.
- `automation_executions`: Partial unique index on `(instagram_account_id, external_target_id)` where `trigger_type IN ('post_comment', 'reel_comment') AND status = 'succeeded'` — enforces Meta's 1-private-reply-per-comment limit at the DB layer.
- `contacts`: `UNIQUE (workspace_id, instagram_account_id, ig_user_id)`.
- `conversations`: `UNIQUE (workspace_id, instagram_account_id, contact_id)`.
- `automation_triggers`: GIN index on `keywords` + B-tree on `(instagram_account_id, trigger_type, is_active)`.
- Every `workspace_id` foreign key column is indexed to keep RLS policy evaluation fast.
