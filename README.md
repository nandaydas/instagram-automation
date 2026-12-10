# SocialFlow — Open-Source Instagram Automation SaaS

Multi-tenant Instagram automation platform built with **React + Vite + TypeScript + Tailwind CSS + shadcn/ui + React Flow** and **Supabase (PostgreSQL, Auth, Row Level Security, Edge Functions)** using **official Meta Instagram APIs**.

Automate Comment-to-DM replies, DM keyword responses, story interactions, lead capture, tracked link CTR, and optional Gemini AI replies from a clean SaaS dashboard.

---

## Features

- **Official Instagram Login & Account Workspaces**: Connect Instagram Professional (Business/Creator) accounts directly via Meta's **Instagram API with Instagram Login** (or optional Unified Login). Each connected Instagram account automatically gets its own workspace with RBAC (`owner`, `admin`, `editor`, `viewer`).
- **Comment-to-DM & Button Cards**: Trigger automated private replies on post/reel comments using keyword rules (`any`, `all`, `exact`, `contains`, excluded keywords, case sensitivity, optional post/reel scoping). Supports Meta **Interactive Button Templates** (`web_url`) with automatic fallback and cleanly spaced text formatting, plus optional public comment replies.
- **Per-Automation Comment Sync**: Manually sync comments for a specific automation/reel on demand alongside real-time Meta webhooks.
- **DM & Story Automation**: Automate incoming DMs, DM keywords, story replies, and story mentions while enforcing Meta's 7-day private reply and 24-hour customer care windows.
- **Visual Workflow Builder**: Interactive `@xyflow/react` editor with Trigger, Condition, Private Reply, Send DM, AI Response, Capture Lead, Add Tag, and End nodes plus draft/published versioning.
- **Inbox & CRM**: Unified DM conversation view with 24-hour window indicators, manual replies, contact profiles, tags, notes, lead capture, and CSV export.
- **Tracked Links & Analytics**: Redirect tracking (`track-redirect`), CTR metrics, execution history, and account/automation/date filtering.
- **Optional Google Gemini AI Assistant**: Workspace-scoped knowledge base/FAQs, tone controls, and instructions executed strictly server-side via Supabase Edge Functions. Works cleanly even when `GEMINI_API_KEY` is omitted.
- **Google Sign-In & Production Security**: Google OAuth via Supabase Auth, AES-256-GCM OAuth token encryption (`instagram_account_secrets` isolated from frontend roles), `X-Hub-Signature-256` HMAC verification, CSRF `oauth_states`, and RLS across all tables.

---

## Tech Stack

- **Frontend**: React 19, Vite, TypeScript (strict), React Router DOM, Tailwind CSS, shadcn/ui, Lucide React, React Hook Form, Zod, TanStack Query, React Flow (`@xyflow/react`)
- **Backend & Database**: Supabase PostgreSQL, Supabase Auth (Google OAuth), Supabase RLS, Supabase Edge Functions (Deno 2)
- **Integrations**: Official Meta Instagram Platform API (`api.instagram.com` / `graph.instagram.com`, default `v27.0`), Google Gemini API (optional)

---

## Documentation

- [ARCHITECTURE.md](./ARCHITECTURE.md) — System architecture, Meta API lifecycle, security model, and DB-backed webhook queue.
- [DATABASE.md](./DATABASE.md) — PostgreSQL schema, constraints, indexes, and RLS design.
- [META_APP_REVIEW.md](./META_APP_REVIEW.md) — Meta App Review scopes, webhook setup, and compliance checklist.
- [DEVELOPMENT_LOG.md](./DEVELOPMENT_LOG.md) — Phase-by-phase engineering log.

---

## Self-Hosting & Local Setup

### 1. Clone & Install
```bash
git clone <your-repo-url>
cd instagram-automation
npm install
```

### 2. Configure Frontend Environment Variables
```bash
cp .env.example .env
```
Fill in only the `VITE_*` variables in `.env`:
- `VITE_SUPABASE_URL` — `https://<your-project-ref>.supabase.co`
- `VITE_SUPABASE_PUBLISHABLE_KEY` — Your Supabase publishable (or anon) key
- `VITE_APP_URL` — `http://localhost:5173` locally (or your production domain)

> Never place `SUPABASE_SERVICE_ROLE_KEY`, Meta App Secrets, `TOKEN_ENCRYPTION_KEY`, or `GEMINI_API_KEY` in `.env` or any `VITE_*` variable.

### 3. Apply Database Migrations & Auth Settings
Link or open your Supabase project and apply the SQL migrations in `supabase/migrations/` in exact order (`supabase db push` or SQL Editor):
1. `20261208000001_initial_schema.sql`
2. `20261208000002_rls_and_grants.sql`
3. `20261208000003_functions.sql`
4. `20261208000004_remove_demo_mode.sql`
5. `20261210000001_user_dm_quota.sql`, `20261210000002_increase_dm_quota_to_25.sql`, & `20261210000005_increase_dm_quota_to_100.sql` (per-user DM quota table & atomic reservation RPCs; defaults to `100` DMs per user, configurable in `user_dm_quotas`)
6. `20261210000003_add_postback_event_type.sql` (enables `postback_received` for 2-step Opening DM button taps)
7. `20261210000004_storage_cleanup_rpc.sql` (auto-prunes old processed `webhook_events` and expired `oauth_states` to minimize DB storage)

In **Supabase Dashboard → Authentication**:
- Enable the **Google** provider under **Sign In / Providers**.
- Under **URL Configuration**, set **Site URL** to your app URL and add both `http://localhost:5173/**` and `https://your-domain.com/**` to **Redirect URLs**.

### 4. Configure Your Meta App
In the [Meta for Developers Dashboard](https://developers.facebook.com/):
1. Add **Instagram API with Instagram Login** (or Unified Login if using Facebook Login for Business).
2. Under **Instagram Business Login → OAuth Redirect URIs**, add:
   ```text
   https://<your-project-ref>.supabase.co/functions/v1/instagram-oauth
   ```
3. Under **Webhooks**, set:
   - **Callback URL**: `https://<your-project-ref>.supabase.co/functions/v1/instagram-webhook`
   - **Verify Token**: Your chosen random `META_WEBHOOK_VERIFY_TOKEN`
   - **Subscribed Fields**: `comments`, `messages` (and optionally `live_comments`)

### 5. Set Edge Function Secrets & Deploy
Set server-side secrets on your linked Supabase project:
```bash
supabase secrets set \
  TOKEN_ENCRYPTION_KEY="$(openssl rand -base64 32)" \
  META_INSTAGRAM_APP_ID="your-instagram-app-id" \
  META_INSTAGRAM_APP_SECRET="your-instagram-app-secret" \
  META_APP_SECRET="your-main-meta-app-secret" \
  META_WEBHOOK_VERIFY_TOKEN="your-webhook-verify-token" \
  META_GRAPH_API_VERSION="v27.0" \
  ALLOWED_APP_ORIGINS="https://your-domain.com,http://localhost:5173"
```
Optional secrets:
- `GEMINI_API_KEY` & `GEMINI_MODEL` (defaults to `gemini-3.5-flash-lite`) for AI Assistant replies.
- `META_LOGIN_CONFIG_ID` only if using Meta Unified Login (`facebook.com/.../dialog/oauth`); leave unset for standalone Instagram Login.
- `META_INSTAGRAM_REDIRECT_URI` only if overriding the default `https://<project-ref>.supabase.co/functions/v1/instagram-oauth`.

Deploy all 5 Edge Functions (use `--no-verify-jwt` as configured in [supabase/config.toml](./supabase/config.toml); each function validates user JWTs or Meta HMAC/verify tokens internally):
```bash
supabase functions deploy instagram-oauth --no-verify-jwt
supabase functions deploy instagram-webhook --no-verify-jwt
supabase functions deploy automation-executor --no-verify-jwt
supabase functions deploy ai-reply --no-verify-jwt
supabase functions deploy track-redirect --no-verify-jwt
```

### 6. Run Locally & Test
```bash
npm run dev      # Start Vite dev server at http://localhost:5173
npm run lint     # Run TypeScript strict typecheck (tsc --noEmit)
npm test         # Run Vitest unit & UI tests
npm run build    # Production TypeScript + Vite build
```

---

## Deploying the Frontend

- **Vercel**: [vercel.json](./vercel.json) is preconfigured with SPA fallback rewrites and security headers. Add `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, and `VITE_APP_URL` in Vercel Project Settings → Environment Variables.
- **Cloudflare Pages**: [public/_redirects](./public/_redirects) and [public/_headers](./public/_headers) are preconfigured. Build command: `npm run build`, output directory: `dist`.

---

## License

Released under the [MIT License](./LICENSE).
