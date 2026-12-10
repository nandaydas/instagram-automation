# SocialFlow — System Architecture

> Production-oriented, multi-tenant Instagram Automation SaaS inspired by Reachlee and ManyChat.

---

## 1. High-Level Overview

SocialFlow uses a strict frontend/backend separation:

- **Frontend SPA (`src/`)**: React 19 + Vite + TypeScript (strict) + Tailwind CSS + shadcn/ui + React Flow (`@xyflow/react`) + TanStack Query + React Hook Form + Zod. Hosted on Vercel or Cloudflare Pages.
- **Database & Auth (`supabase/migrations/`, `supabase/seed.sql`)**: Supabase PostgreSQL with Row Level Security (RLS) on every public table, explicit role grants, and Supabase Auth.
- **Serverless Backend (`supabase/functions/`)**: Supabase Edge Functions (Deno 2) handling privileged operations:
  - `instagram-oauth` — Instagram Login OAuth flow, state validation, token exchange, AES-GCM encryption, token refresh, account sync, and disconnection.
  - `instagram-webhook` — Meta Webhook GET verification, POST HMAC-SHA256 signature verification, event normalization, idempotent deduplication, and lightweight dispatch.
  - `automation-executor` — Database-backed queue processor & pure automation evaluation/execution engine (modularized so it can later move to a dedicated worker without rewriting business logic).
  - `ai-reply` — Server-side AI provider abstraction (Google Gemini API) with workspace business knowledge, FAQ injection, tone controls, conversation context, and safe fallback when unconfigured.
  - `track-redirect` — Public tracked link click logger and HTTP redirect handler.

No Redis, BullMQ, or Docker is used in v1. Background reliability is achieved via PostgreSQL `webhook_events` + `automation_executions` state machines (`pending` -> `processing` -> `processed` / `failed`), idempotency keys, and Edge Function invocations.

---

## 2. Directory Structure

```text
src/
  app/
    providers/          # QueryClient, Auth, Workspace, Theme providers
    routes/             # React Router v7 route definitions & ProtectedRoute guards
  components/
    ui/                 # shadcn/ui primitives (Button, Card, Dialog, Input, etc.)
    layout/             # AppShell, Sidebar, Topbar, WorkspaceSwitcher, ThemeToggle
    dashboard/          # Overview KPI cards & recent activity feed
    automations/        # Simple Automation form (with Button/Text preview), rules list, execution logs
    workflow-builder/   # React Flow editor, custom nodes, inspector panel, validator
    inbox/              # Conversation list, thread view, composer, contact sidebar
    contacts/           # CRM table, tags manager, contact detail drawer, CSV export
    analytics/          # Filter bar, charts, CTR & execution metrics
  pages/
    auth/               # Login (Google OAuth)
    dashboard/          # OverviewPage
    automations/        # AutomationsPage, WorkflowBuilderPage
    inbox/              # InboxPage
    contacts/           # ContactsPage
    analytics/          # AnalyticsPage
    legal/              # PrivacyPolicyPage, DataDeletionPage
    settings/           # SettingsPage, InstagramAccountsPage, AiAssistantPage
    oauth/              # InstagramOAuthCallbackPage
  modules/
    auth/               # Supabase Auth service (Google OAuth), session hooks
    workspaces/         # Workspace CRUD, members, RBAC permissions (auto-provisioned per IG account)
    instagram/          # Connected accounts, media & comment sync, OAuth trigger
    automations/        # Pure matching/evaluation & message/button builder engine, CRUD, tracked links
    messaging/          # Conversations, messages, 24h window eligibility checks
    contacts/           # Contacts, tags, leads, notes, CSV serialization
    ai/                 # AI settings, knowledge/FAQ management, Edge Function client
    analytics/          # Aggregation queries & date/account/automation filters
  hooks/                # Reusable UI/data hooks (useDebounce, useToast, etc.)
  lib/                  # supabaseClient, queryClient, env validation, edgeFunctionError, utils
  types/                # Shared domain types, Workflow JSON schema
  utils/                # Exported shared formatting/validation helpers

supabase/
  config.toml           # Supabase project & Edge Function configuration
  migrations/           # Ordered PostgreSQL SQL migrations with RLS & indexes
  seed.sql              # Production seed placeholder
  functions/
    _shared/            # Shared Deno modules: crypto, metaApi, automationMatcher, aiProvider, cors, supabaseAdmin
    instagram-oauth/
    instagram-webhook/
    automation-executor/
    ai-reply/
    track-redirect/

tests/                  # Vitest unit & integration tests
```

---

## 3. Official Meta Instagram API Specification

SocialFlow uses **only official Meta APIs** under the **Instagram API with Instagram Login** flow (`graph.instagram.com` & `api.instagram.com`), with optional backward-compatible **Meta Unified Login** (`facebook.com/.../dialog/oauth` & `graph.facebook.com`) when `META_LOGIN_CONFIG_ID` is configured. No unofficial endpoints, password login, scraping, or browser automation are ever used.

### 3.1 Permissions & Scopes (Current Instagram Login)

Deprecated short names (`business_basic`, `business_manage_comments`, etc.) are NOT used. We request:
- `instagram_business_basic` — Profile, account info, and media reading.
- `instagram_business_manage_comments` — Reading comments and posting public comment replies.
- `instagram_business_manage_messages` — Private comment replies, incoming DMs, story replies/mentions, and sending DMs (text and `web_url` Button Templates).

### 3.2 OAuth & Token Lifecycle

1. **Authorization Redirect**:
   - `GET https://www.instagram.com/oauth/authorize`
   - Params: `enable_fb_login=0`, `force_authentication=1`, `client_id`, `redirect_uri`, `response_type=code`, `scope`, `state` (cryptographically random token stored in `oauth_states` with 10-min TTL and workspace/user binding).
2. **Code -> Short-Lived Token (1 hour)**:
   - `POST https://api.instagram.com/oauth/access_token` (`application/x-www-form-urlencoded`)
   - Params: `client_id`, `client_secret`, `grant_type=authorization_code`, `redirect_uri`, `code`
3. **Short-Lived -> Long-Lived Token (60 days)**:
   - `GET https://graph.instagram.com/access_token`
   - Params: `grant_type=ig_exchange_token`, `client_secret`, `access_token`
4. **Token Refresh (before 60-day expiry, after >= 24h)**:
   - `GET https://graph.instagram.com/refresh_access_token`
   - Params: `grant_type=ig_refresh_token`, `access_token`
5. **Token Storage**:
   - Tokens are encrypted at rest inside `instagram_accounts.encrypted_access_token` using AES-256-GCM (`TOKEN_ENCRYPTION_KEY` Edge Function secret) before writing to PostgreSQL. Frontend clients never read `encrypted_access_token` (enforced via column/view separation or explicit RPC/Edge Function sanitization).

### 3.3 Core Graph API Endpoints (`META_GRAPH_API_VERSION`, default `v27.0`)

- **Account Info**: `GET https://graph.instagram.com/{v}/me?fields=id,user_id,username,name,account_type,profile_picture_url,followers_count,media_count`
- **Media List & Single Media**: `GET https://graph.instagram.com/{v}/me/media` and `GET https://graph.instagram.com/{v}/{media-id}`
- **Comment Retrieval**: `GET https://graph.instagram.com/{v}/{media-id}/comments?fields=id,text,username,timestamp,from`
- **Public Comment Reply**: `POST https://graph.instagram.com/{v}/{comment-id}/replies`
- **Private Comment Reply (Comment-to-DM)**:
  - `POST https://graph.instagram.com/{v}/{ig-user-id}/messages`
  - Body: `{ "recipient": { "comment_id": "<COMMENT_ID>" }, "message": { "text": "..." } }` or Meta `button` template (`web_url`) with automatic fallback to formatted spaced text.
  - Rules enforced: **7-day window** from comment timestamp; **one-shot limit** (at most 1 private reply per `comment_id`, tracked in `automation_executions`).
- **Direct Message Reply**:
  - `POST https://graph.instagram.com/{v}/{ig-user-id}/messages`
  - Body: `{ "recipient": { "id": "<IGSID>" }, "message": ... }` (text or Button Template).
  - Rules enforced: **24-hour customer care window** from last incoming user message (`conversations.window_expires_at`).

### 3.4 Webhooks

- **GET Verification**: Validates `hub.mode === "subscribe"` and `hub.verify_token === META_WEBHOOK_VERIFY_TOKEN`, returns `200` with `hub.challenge`.
- **POST Signature Verification**: Reads raw request bytes, computes `HMAC-SHA256` against configured secrets (`META_APP_SECRET`, `META_INSTAGRAM_APP_SECRET`), compares against `X-Hub-Signature-256` (`sha256=...`) using timing-safe comparison.
- **Event Normalization & Deduplication**:
  - `changes` (`field: "comments"`): normalized to `comment_created` (`external_event_id = comment_id`).
  - `messaging` (`message` without `is_echo`):
    - If `message.reply_to.story` exists -> `story_reply`
    - Else if `message.attachments` contains `story_mention` -> `story_mention`
    - Else -> `dm_received`
    - `external_event_id = message.mid`.
  - Duplicate protection via unique constraint on `(instagram_account_id, external_event_id)` in `webhook_events`.
- **Asynchronous Dispatch**:
  - `instagram-webhook` persists normalized events in `webhook_events` (`status = 'pending'`) and returns `200 OK` quickly to Meta.
  - Invokes `automation-executor` asynchronously (`EdgeRuntime.waitUntil` where available or non-blocking internal trigger) to process pending events.

---

## 4. Security & Multi-Tenancy Model

1. **Workspace Isolation**: Every business entity carries `workspace_id`. Each connected Instagram account maps to a dedicated `@username` workspace, and PostgreSQL RLS enforces membership via `private.is_workspace_member(workspace_id)` and role checks via `private.has_workspace_role(workspace_id, roles)`.
2. **Zero Privileged Secrets in Frontend**: Only `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY` (or legacy `VITE_SUPABASE_ANON_KEY`), and optional `VITE_APP_URL` live in frontend env. Service-role keys, Meta App Secrets, `TOKEN_ENCRYPTION_KEY`, and `GEMINI_API_KEY` reside strictly in Supabase Edge Function secrets.
3. **Token Safety**: `instagram_account_secrets` isolates encrypted tokens with zero `authenticated`/`anon` grants so frontend queries only ever access non-sensitive account metadata (`token_expires_at`, `status`, `username`).
4. **Live-Only Production Data**: Mock/demo generators and `is_demo` tables/columns were removed in migration `20261208000004_remove_demo_mode.sql`; only real verified webhook/API interactions are recorded.
5. **AI Abstraction**: `supabase/functions/_shared/aiProvider.ts` defines an `AiProvider` interface with `GeminiAiProvider` and `FallbackAiProvider` so the platform operates cleanly even without `GEMINI_API_KEY`.
