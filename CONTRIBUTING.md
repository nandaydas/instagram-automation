# Contributing to SocialFlow

Thank you for your interest in contributing to SocialFlow! Contributions, bug reports, documentation improvements, and feature pull requests are welcome.

## Development Setup

1. **Fork & clone** the repository:
   ```bash
   git clone https://github.com/nandaydas/instagram-automation.git
   cd instagram-automation
   npm install
   ```
2. **Configure environment variables**:
   Copy `.env.example` to `.env` and populate your Supabase project URL and publishable key (never put server secrets like `META_INSTAGRAM_APP_SECRET`, `TOKEN_ENCRYPTION_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, or `GEMINI_API_KEY` into `VITE_*` variables).
3. **Database & Edge Functions**:
   Follow [README.md](./README.md) to apply the SQL migrations in `supabase/migrations/` and deploy the Edge Functions (`instagram-oauth`, `instagram-webhook`, `automation-executor`, `ai-reply`, `track-redirect`).

## Quality Checks

Before opening a pull request, make sure all local checks pass cleanly:

```bash
npm run lint     # TypeScript strict type check (tsc --noEmit)
npm test         # Vitest unit & UI test suite
npm run build    # Production TypeScript + Vite build
```

## Coding Guidelines

- **Official Meta APIs only**: Never introduce unofficial Instagram APIs, password login, scraping, or private endpoints.
- **Keep secrets server-side**: Privileged tokens and keys belong strictly in Supabase Edge Function secrets.
- **Workspace isolation**: Every customer-owned record must remain scoped by `workspace_id` with PostgreSQL Row Level Security (RLS) enforced.
- **Modular structure**: Keep business logic in `src/modules/` and `_shared/` Edge Function helpers separate from UI components.
- **Tests & Docs**: Add or update Vitest tests under `tests/` when changing automation matching, formatting, or security logic, and update relevant docs (`README.md`, `ARCHITECTURE.md`, `DATABASE.md`) when schema or env vars change.

## Pull Request Process

1. Create a descriptive branch from `main` (e.g., `feat/story-mention-preview` or `fix/webhook-dedupe`).
2. Keep pull requests focused on a single feature or fix.
3. Fill out `.github/PULL_REQUEST_TEMPLATE.md` and confirm `npm run lint`, `npm test`, and `npm run build` pass.
4. Be respectful and follow our [Code of Conduct](./CODE_OF_CONDUCT.md).
