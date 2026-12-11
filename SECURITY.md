# Security Policy

## Reporting a Vulnerability

We take the security of SocialFlow and its users seriously. If you discover a security vulnerability (for example, an RLS bypass, token exposure, OAuth CSRF flaw, or webhook signature issue):

1. **Please do not open a public GitHub issue.**
2. Report it privately using **GitHub Private Vulnerability Reporting** (`Security` tab → `Report a vulnerability` on this repository).
3. Include as much detail as possible: steps to reproduce, affected files/endpoints, potential impact, and any suggested remediation.

We will acknowledge receipt promptly, investigate, and coordinate a fix before public disclosure.

## Security Architecture Highlights

- **Zero secrets in frontend**: Only `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, and `VITE_APP_URL` are exposed to the browser bundle.
- **Encrypted tokens at rest**: Meta OAuth access tokens are AES-256-GCM encrypted (`TOKEN_ENCRYPTION_KEY`) and isolated in `public.instagram_account_secrets` with zero browser-role (`anon` / `authenticated`) grants.
- **Row Level Security**: Enabled across all public PostgreSQL tables using `private.is_workspace_member()` and `private.has_workspace_role()`.
- **Webhook verification**: All incoming Meta webhook `POST` requests require valid HMAC-SHA256 `X-Hub-Signature-256` verification over raw request bytes.
- **Server-enforced DM quotas**: Per-user DM quotas (`user_dm_quotas`) are read-only for `authenticated` clients and mutated strictly via `service_role` RPCs.
