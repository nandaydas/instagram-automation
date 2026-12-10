# SocialFlow — Development Log & Implementation Checklist

## Roadmap Status

- [x] **Phase 0 — Planning**: Workspace initialized, Meta Instagram Login & Messaging API verified, `ARCHITECTURE.md`, `DATABASE.md`, `DEVELOPMENT_LOG.md` created.
- [x] **Phase 1 — Foundation**: React + Vite + TypeScript strict (`tsconfig.app.json`), Tailwind CSS, shadcn/ui primitives, React Router DOM, TanStack Query, React Hook Form + Zod, Supabase client, PostgreSQL migrations (`00001`, `00002`, `00003`, `00004`), `seed.sql`.
- [x] **Phase 2 — Authentication & Multi-tenancy**: Google Sign-In via Supabase Auth, protected routes, user profiles, automatic workspace creation/switching per connected Instagram account (`@username`), team members & RBAC (`owner`, `admin`, `editor`, `viewer`), RLS across all public tables.
- [x] **Phase 3 — Instagram Integration**: Official Meta Instagram Login OAuth (`instagram-oauth`, with optional Unified Login fallback), CSRF `oauth_states`, AES-256-GCM encrypted `instagram_account_secrets`, token expiry & 60-day refresh, webhook GET verification & HMAC-SHA256 POST verification (`instagram-webhook`), event normalization, deduplication, DB-backed event queue (`webhook_events` -> `automation-executor`), per-automation manual comment sync.
- [x] **Phase 4 — Comment-to-DM MVP**: Simple Automation dialog (`SimpleAutomationDialog`), pure keyword matching engine (`exact`, `contains`, `any`, `all`, excluded keywords, case sensitivity, media ID scoping), private comment reply + optional public reply, Meta **Button Template** (`web_url`) + spaced text fallback, 7-day & one-shot `comment_id` enforcement, tracked redirect links (`track-redirect`), execution logs.
- [x] **Phase 5 — DM Automation**: Incoming DM, story reply, and story mention normalization (`dm_received`, `dm_keyword`, `story_reply`, `story_mention`), 24-hour Meta messaging window enforcement, conversation & message history, automatic contact creation.
- [x] **Phase 6 — Dashboard UI**: Overview KPIs, Automations management & execution history, Inbox with 24h window badge & AI draft helper, Contacts/Leads CRM + tags + CSV export, Analytics with date/account/automation filters, Instagram Accounts, AI Assistant, Settings + Audit Logs, Privacy Policy & Data Deletion pages. Light theme default + Dark mode toggle.
- [x] **Phase 7 — Visual Workflow Builder**: React Flow (`@xyflow/react`) canvas with Trigger, Condition, Private Reply, Send DM, AI Response, Capture Lead, Add Tag, and End nodes, node inspector (including link style & button label), graph validation, draft & published JSON snapshots in `automation_versions`.
- [x] **Phase 8 — AI Assistant**: `ai-reply` Edge Function with `AiProvider` abstraction (`GeminiAiProvider` + `FallbackAiProvider`), business knowledge/FAQ CRUD, tone & system instructions, live preview playground, safe operation when `GEMINI_API_KEY` is unconfigured.
- [x] **Phase 9 — Production Readiness & Open Source**: Live-only migration (`20261208000004_remove_demo_mode.sql`), RLS & advisor hardening, Vite chunk optimization, Vitest test suite (`tests/`), `META_APP_REVIEW.md`, `README.md`, `LICENSE` (MIT), `.env.example`.

---

## Log Entries

### Phase 0–9 — Initial Architecture, Database & Full-Stack Implementation (2026-12-08)
- Verified Meta **Instagram API with Instagram Login** endpoints, scopes (`instagram_business_basic`, `instagram_business_manage_comments`, `instagram_business_manage_messages`), token refresh (`ig_refresh_token`), private reply 7-day/one-shot constraints, and `X-Hub-Signature-256` verification.
- Built PostgreSQL multi-tenant schema (`supabase/migrations/20261208000001_initial_schema.sql` through `00004`) with explicit `GRANT`s, `(select auth.uid())` RLS policies, and isolated `instagram_account_secrets` & `oauth_states` tables.
- Implemented Deno 2 Edge Functions (`instagram-oauth`, `instagram-webhook`, `automation-executor`, `ai-reply`, `track-redirect`) with `_shared` crypto, Meta API client, matcher, and AI provider abstraction.
- Built React + Vite SPA (`src/app/`, `src/modules/`, `src/components/`, `src/pages/`) with Google Sign-In, per-account Instagram workspaces, Comment-to-DM & DM automation, CRM, Analytics, and React Flow visual builder.

### Production Hardening & UX Enhancements (2026-12-10)
- Removed demo-mode code/columns (`20261208000004_remove_demo_mode.sql`) so the platform runs strictly on live Meta webhook and Graph API data.
- Mapped each connected Instagram account automatically to its own workspace (`@username`) during OAuth completion.
- Added per-automation/per-video comment sync (`sync_comments` with `automationId` and `fetchSingleMedia`).
- Added Meta **Interactive Button Template** (`template_type: "button"`, `web_url`) with automatic fallback and cleanly spaced text formatting (`\n\n`) plus live DM preview in the automation builder.
- Audited open-source metadata (`README.md`, `.env.example`, `package.json`, `LICENSE`, `ARCHITECTURE.md`, `DATABASE.md`, `META_APP_REVIEW.md`) and verified `npm run lint`, `npm test`, and `npm run build`.
