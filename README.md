# SocialFlow — Multi-Tenant Instagram Automation SaaS

Production-oriented, multi-tenant Instagram automation platform built with **React + Vite + TypeScript + Tailwind + shadcn/ui + React Flow** and **Supabase (PostgreSQL, Auth, RLS, Edge Functions)**.

## Architecture & Docs

- [ARCHITECTURE.md](./ARCHITECTURE.md) — System design, Meta Instagram Login spec, security model, and DB-backed queue architecture.
- [DATABASE.md](./DATABASE.md) — Normalized 22-table PostgreSQL schema, RLS policies, and indexes.
- [DEVELOPMENT_LOG.md](./DEVELOPMENT_LOG.md) — Implementation checklist and phase log.
- [META_APP_REVIEW.md](./META_APP_REVIEW.md) — Meta App Review permissions, webhook setup, and compliance checklist.

---

## Quick Start

### 1. Install Dependencies
```bash
npm install
```

### 2. Configure Environment Variables
```bash
cp .env.example .env
```
Populate `.env` with your Supabase project URL and publishable/anon key:
- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_ANON_KEY`
- `VITE_APP_URL` (e.g., `http://localhost:5173`)
- `VITE_DEMO_MODE_ENABLED=true`

### 3. Apply Database Migrations
Run the SQL files in `supabase/migrations/` in order on your Supabase project (via Supabase Dashboard SQL Editor or `supabase db push`):
1. `20261208000001_initial_schema.sql`
2. `20261208000002_rls_and_grants.sql`
3. `20261208000003_functions.sql`

### 4. Deploy Supabase Edge Functions & Secrets
Set server-only secrets (never put these in `.env` / `VITE_*`):
```bash
supabase secrets set \
  META_INSTAGRAM_APP_ID=... \
  META_INSTAGRAM_APP_SECRET=... \
  META_INSTAGRAM_REDIRECT_URI=https://your-domain.com/oauth/instagram/callback \
  META_WEBHOOK_VERIFY_TOKEN=... \
  META_GRAPH_API_VERSION=v26.0 \
  TOKEN_ENCRYPTION_KEY=$(openssl rand -base64 32) \
  GEMINI_API_KEY=optional-gemini-api-key
```
Deploy Edge Functions:
```bash
supabase functions deploy instagram-oauth
supabase functions deploy instagram-webhook
supabase functions deploy automation-executor
supabase functions deploy ai-reply
supabase functions deploy track-redirect
```

### 5. Run Frontend & Tests
```bash
npm run dev      # Start Vite dev server
npm run lint     # TypeScript strict check
npm test         # Run Vitest suite
npm run build    # Production bundle build
```

### 6. Deploy Frontend (Vercel or Cloudflare Pages)
- **Vercel**: [vercel.json](./vercel.json) is preconfigured with SPA rewrites and security headers. Set `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, and `VITE_APP_URL=https://your-domain.com` in Vercel Project Environment Variables.
- **Cloudflare Pages**: [public/_redirects](./public/_redirects) and [public/_headers](./public/_headers) are preconfigured. Build command: `npm run build`, output directory: `dist`.
- **Supabase Production Auth & Secrets**:
  - Add `https://your-domain.com/**` to Supabase **Authentication → URL Configuration → Redirect URLs** and update **Site URL** to `https://your-domain.com`.
  - Optionally set `ALLOWED_APP_ORIGINS=https://your-domain.com` on Supabase Edge Function secrets to restrict OAuth callback relay origins.
