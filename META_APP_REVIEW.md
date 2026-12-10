# Meta App Review Preparation Guide — SocialFlow

To move SocialFlow from Development Mode to Live Production with Meta's **Instagram API with Instagram Login**, submit the following permissions for App Review inside the Meta App Dashboard.

---

## 1. Permissions & Justification

| Scope | Why SocialFlow Needs It | Screencast Flow |
|---|---|---|
| `instagram_business_basic` | Connect the user's Instagram Business/Creator account, display `@username`, profile picture, and list media posts/reels so users can target specific posts in automations. | Show clicking **Connect Instagram Account**, completing Instagram Login, and seeing the connected `@username` and media list in SocialFlow. |
| `instagram_business_manage_comments` | Listen to `comments` webhooks and optionally post public comment replies on media owned by the authenticated creator/business. | Show creating a Comment-to-DM automation, commenting `GUIDE` on a test post, and receiving the automated reply. |
| `instagram_business_manage_messages` | Send one-shot **Private Replies** (`recipient.comment_id`) within 7 days of a comment, receive incoming DMs/story replies via the `messages` webhook, and send manual/automated DMs (text or Interactive `web_url` Button Templates) within Meta's 24-hour messaging window. | Show the triggered Private Reply arriving in Instagram DMs, the user replying back, and SocialFlow displaying and replying inside the 24-hour Inbox window. |

---

## 2. Webhook Configuration in Meta App Dashboard

1. **Callback URL**: `https://<your-project-ref>.supabase.co/functions/v1/instagram-webhook`
2. **Verify Token**: Must match `META_WEBHOOK_VERIFY_TOKEN` in Supabase Edge Function secrets.
3. **Subscribed Fields**:
   - `comments`
   - `messages`
   - `messaging_postbacks` (required for 2-step Opening DM postback buttons)
   - `live_comments` (optional)
4. **Signature Security**: Every `POST` request is verified against `X-Hub-Signature-256` using `META_APP_SECRET` and/or `META_INSTAGRAM_APP_SECRET` over raw request bytes.

---

## 3. Compliance Checklist

- Official Meta endpoints only (`api.instagram.com` & `graph.instagram.com`).
- No password collection, scraping, or private endpoints.
- OAuth state validation (`oauth_states` table with 10-min TTL, single-use `consumed_at`).
- AES-256-GCM encryption at rest (`instagram_account_secrets` isolated from frontend roles).
- One-shot private reply limit enforced via partial unique index `automation_executions_comment_oneshot_uidx`.
- 7-day private reply window & 24-hour DM customer care window enforced in `automation-executor` and `instagram-oauth`.
- Account disconnection immediately deletes `instagram_account_secrets` and sets `status = 'disconnected'`.
