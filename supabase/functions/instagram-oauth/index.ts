import { corsHeaders, errorResponse, jsonResponse } from '../_shared/cors.ts'
import { decryptSecret, encryptSecret } from '../_shared/crypto.ts'
import {
  buildAuthorizeUrl,
  exchangeCodeForShortLivedToken,
  exchangeForLongLivedToken,
  exchangeUnifiedCodeForToken,
  fetchInstagramMedia,
  fetchInstagramProfile,
  fetchMediaComments,
  fetchSingleMedia,
  fetchUnifiedInstagramAccounts,
  INSTAGRAM_LOGIN_SCOPES,
  type MetaAuthMode,
  refreshLongLivedToken,
  sendDirectMessage,
  sendPublicCommentReply,
  subscribeAppToWebhooks,
} from '../_shared/metaApi.ts'
import {
  getSupabaseAdmin,
  requireAuthenticatedUser,
  requireWorkspaceRole,
} from '../_shared/supabaseAdmin.ts'
import { refundDmQuota, reserveDmQuota } from '../_shared/dmQuota.ts'
import { findMatchingTriggersForEvent } from '../_shared/triggerMatcher.ts'

function buildWorkspaceSlug(username: string): string {
  const cleaned = username
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)
  const base = cleaned.length >= 2 ? cleaned : 'instagram'
  const suffix = crypto.randomUUID().slice(0, 6)
  return `${base}-${suffix}`
}

function getEncryptionSecret(): string {
  const secret = Deno.env.get('TOKEN_ENCRYPTION_KEY')
  if (!secret || secret.trim().length < 16) {
    throw new Error('TOKEN_ENCRYPTION_KEY is not configured on the server')
  }
  return secret
}

function getMetaOAuthConfig() {
  const clientId = Deno.env.get('META_INSTAGRAM_APP_ID')
  const clientSecret = Deno.env.get('META_INSTAGRAM_APP_SECRET')
  const configId = Deno.env.get('META_LOGIN_CONFIG_ID')?.trim() || undefined
  const supabaseUrl = Deno.env.get('SUPABASE_URL')?.replace(/\/+$/, '') ?? ''
  const defaultMetaRedirect =
    Deno.env.get('META_INSTAGRAM_REDIRECT_URI')?.trim() ||
    `${supabaseUrl}/functions/v1/instagram-oauth`

  if (!clientId || !clientSecret) {
    throw new Error(
      'META_INSTAGRAM_APP_ID or META_INSTAGRAM_APP_SECRET is not configured',
    )
  }

  const mode: MetaAuthMode = configId ? 'unified' : 'instagram_login'
  return { clientId, clientSecret, configId, defaultMetaRedirect, mode }
}

function getAccountMode(account: { account_type?: string | null }): MetaAuthMode {
  return account.account_type === 'UNIFIED_BUSINESS' ? 'unified' : 'instagram_login'
}

async function getDecryptedAccountToken(
  admin: ReturnType<typeof getSupabaseAdmin>,
  accountId: string,
): Promise<string> {
  const { data, error } = await admin
    .from('instagram_account_secrets')
    .select('encrypted_access_token')
    .eq('instagram_account_id', accountId)
    .maybeSingle()

  if (error || !data?.encrypted_access_token) {
    throw new Error('No stored access token found for this Instagram account')
  }
  return decryptSecret(data.encrypted_access_token, getEncryptionSecret())
}

function isAllowedFrontendCallback(urlStr: string): boolean {
  try {
    const parsed = new URL(urlStr)
    if (parsed.pathname !== '/oauth/instagram/callback') return false
    if (
      parsed.protocol === 'http:' &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')
    ) {
      return true
    }
    if (parsed.protocol !== 'https:') return false
    const allowedEnv = (Deno.env.get('ALLOWED_APP_ORIGINS') ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
    if (allowedEnv.length === 0) return true
    return allowedEnv.includes(parsed.origin)
  } catch {
    return false
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  // GET: Built-in HTTPS OAuth Callback Relay (Meta Unified Login requires https:// redirect_uri)
  // Redirects browser back to the SPA /oauth/instagram/callback with code & state.
  if (req.method === 'GET') {
    const url = new URL(req.url)
    const state = url.searchParams.get('state') ?? ''
    const code = url.searchParams.get('code') ?? ''
    const error = url.searchParams.get('error') ?? ''
    const errorDesc = url.searchParams.get('error_description') ?? ''

    let targetCallback = 'http://localhost:5173/oauth/instagram/callback'
    if (state) {
      try {
        const admin = getSupabaseAdmin()
        const { data: stateRow } = await admin
          .from('oauth_states')
          .select('redirect_uri')
          .eq('state_token', state)
          .maybeSingle()
        if (
          stateRow?.redirect_uri &&
          isAllowedFrontendCallback(stateRow.redirect_uri)
        ) {
          targetCallback = stateRow.redirect_uri
        }
      } catch (lookupErr) {
        console.error('OAuth relay lookup error:', lookupErr)
      }
    }

    const dest = new URL(targetCallback)
    if (code) dest.searchParams.set('code', code)
    if (state) dest.searchParams.set('state', state)
    if (error) dest.searchParams.set('error', error)
    if (errorDesc) dest.searchParams.set('error_description', errorDesc)

    return new Response(null, {
      status: 302,
      headers: {
        Location: dest.toString(),
        'Cache-Control': 'no-store',
      },
    })
  }

  try {
    const { userId } = await requireAuthenticatedUser(req)
    const admin = getSupabaseAdmin()
    const body = (await req.json()) as Record<string, unknown>
    const action = String(body.action ?? '')
    const workspaceId = String(body.workspaceId ?? '')

    if (!workspaceId) {
      return errorResponse('workspaceId is required', 400)
    }

    switch (action) {
      case 'start': {
        await requireWorkspaceRole(admin, workspaceId, userId, ['owner', 'admin'])
        const { clientId, configId, defaultMetaRedirect, mode } = getMetaOAuthConfig()
        const frontendCallbackUrl = String(
          body.redirectUri ?? 'http://localhost:5173/oauth/instagram/callback',
        )
        if (!isAllowedFrontendCallback(frontendCallbackUrl)) {
          return errorResponse('Invalid frontend callback URL', 400, 'INVALID_CALLBACK')
        }

        const stateToken = crypto.randomUUID() + '-' + crypto.randomUUID()
        const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString()

        const { error } = await admin.from('oauth_states').insert({
          state_token: stateToken,
          workspace_id: workspaceId,
          user_id: userId,
          redirect_uri: frontendCallbackUrl,
          expires_at: expiresAt,
        })
        if (error) throw new Error(error.message)

        const authorizeUrl = buildAuthorizeUrl({
          mode,
          clientId,
          configId,
          redirectUri: defaultMetaRedirect,
          state: stateToken,
        })

        return jsonResponse({ authorizeUrl, state: stateToken, mode })
      }

      case 'exchange': {
        await requireWorkspaceRole(admin, workspaceId, userId, ['owner', 'admin'])
        const code = String(body.code ?? '').trim()
        const state = String(body.state ?? '').trim()
        if (!code || !state) {
          return errorResponse('code and state are required', 400)
        }

        const { data: stateRow, error: stateErr } = await admin
          .from('oauth_states')
          .select('*')
          .eq('state_token', state)
          .eq('workspace_id', workspaceId)
          .eq('user_id', userId)
          .maybeSingle()

        if (stateErr || !stateRow) {
          return errorResponse('Invalid OAuth state token', 400, 'INVALID_STATE')
        }
        if (stateRow.consumed_at) {
          return errorResponse('OAuth state token already used', 400, 'STATE_USED')
        }
        if (new Date(stateRow.expires_at).getTime() < Date.now()) {
          return errorResponse('OAuth state token expired', 400, 'STATE_EXPIRED')
        }

        await admin
          .from('oauth_states')
          .update({ consumed_at: new Date().toISOString() })
          .eq('id', stateRow.id)

        const { clientId, clientSecret, defaultMetaRedirect, mode } =
          getMetaOAuthConfig()

        let finalAccessToken = ''
        let tokenExpiresAt: string | null = null
        let profilesToSave: Array<{
          igUserId: string
          igScopedId: string | null
          username: string
          name: string | null
          accountType: string
          profilePictureUrl: string | null
          followersCount: number
          mediaCount: number
        }> = []

        if (mode === 'unified') {
          const tokenData = await exchangeUnifiedCodeForToken({
            clientId,
            clientSecret,
            redirectUri: defaultMetaRedirect,
            code,
          })
          finalAccessToken = tokenData.access_token
          tokenExpiresAt = tokenData.expires_in
            ? new Date(Date.now() + tokenData.expires_in * 1000).toISOString()
            : null

          const igProfiles = await fetchUnifiedInstagramAccounts(finalAccessToken)
          profilesToSave = igProfiles.map((p) => ({
            igUserId: String(p.user_id ?? p.id),
            igScopedId: p.id,
            username: p.username,
            name: p.name ?? null,
            accountType: 'UNIFIED_BUSINESS',
            profilePictureUrl: p.profile_picture_url ?? null,
            followersCount: p.followers_count ?? 0,
            mediaCount: p.media_count ?? 0,
          }))
        } else {
          const shortLived = await exchangeCodeForShortLivedToken({
            clientId,
            clientSecret,
            redirectUri: defaultMetaRedirect,
            code,
          })
          const longLived = await exchangeForLongLivedToken({
            clientSecret,
            shortLivedToken: shortLived.access_token,
          })
          finalAccessToken = longLived.access_token
          tokenExpiresAt = new Date(
            Date.now() + longLived.expires_in * 1000,
          ).toISOString()

          const profile = await fetchInstagramProfile(finalAccessToken, 'instagram_login')
          profilesToSave = [
            {
              igUserId: String(profile.user_id ?? profile.id ?? shortLived.user_id),
              igScopedId: profile.id,
              username: profile.username,
              name: profile.name ?? null,
              accountType: profile.account_type ?? 'BUSINESS',
              profilePictureUrl: profile.profile_picture_url ?? null,
              followersCount: profile.followers_count ?? 0,
              mediaCount: profile.media_count ?? 0,
            },
          ]
        }

        const encryptedToken = await encryptSecret(
          finalAccessToken,
          getEncryptionSecret(),
        )

        let primaryAccount: Record<string, unknown> | null = null

        for (const p of profilesToSave) {
          // Treat every Instagram account as its own workspace:
          // 1. If this ig_user_id is already connected in a workspace this user admins, reuse it.
          // 2. Else if the current workspace has zero Instagram accounts, rename it to @username and use it.
          // 3. Else auto-create a dedicated workspace named @username for this Instagram account.
          let targetWorkspaceId = workspaceId

          const { data: existingMatches } = await admin
            .from('instagram_accounts')
            .select('id, workspace_id')
            .eq('ig_user_id', p.igUserId)

          let matchedWorkspaceId: string | null = null
          for (const match of existingMatches ?? []) {
            const { data: membership } = await admin
              .from('workspace_members')
              .select('role')
              .eq('workspace_id', match.workspace_id)
              .eq('user_id', userId)
              .in('role', ['owner', 'admin'])
              .maybeSingle()
            if (membership) {
              matchedWorkspaceId = String(match.workspace_id)
              break
            }
          }

          if (matchedWorkspaceId) {
            targetWorkspaceId = matchedWorkspaceId
          } else {
            const { count: currentAccountCount } = await admin
              .from('instagram_accounts')
              .select('id', { count: 'exact', head: true })
              .eq('workspace_id', workspaceId)

            if ((currentAccountCount ?? 0) === 0) {
              await admin
                .from('workspaces')
                .update({ name: `@${p.username}` })
                .eq('id', workspaceId)
              targetWorkspaceId = workspaceId
            } else {
              const { data: newWorkspace, error: wsErr } = await admin
                .from('workspaces')
                .insert({
                  name: `@${p.username}`,
                  slug: buildWorkspaceSlug(p.username),
                  owner_id: userId,
                  plan_tier: 'free',
                })
                .select('id')
                .single()
              if (wsErr || !newWorkspace) {
                throw new Error(
                  wsErr?.message ?? 'Failed to provision workspace for Instagram account',
                )
              }
              targetWorkspaceId = String(newWorkspace.id)
            }
          }

          const webhookSubscribed = await subscribeAppToWebhooks({
            accessToken: finalAccessToken,
            igUserId: p.igUserId,
            mode,
          })

          const { data: account, error: upsertErr } = await admin
            .from('instagram_accounts')
            .upsert(
              {
                workspace_id: targetWorkspaceId,
                ig_user_id: p.igUserId,
                ig_scoped_id: p.igScopedId,
                username: p.username,
                name: p.name,
                account_type: p.accountType,
                profile_picture_url: p.profilePictureUrl,
                followers_count: p.followersCount,
                media_count: p.mediaCount,
                scopes:
                  mode === 'unified'
                    ? ['instagram_basic', 'instagram_manage_comments', 'instagram_manage_messages']
                    : [...INSTAGRAM_LOGIN_SCOPES],
                token_expires_at: tokenExpiresAt,
                token_last_refreshed_at: new Date().toISOString(),
                status: 'connected',
                webhook_subscribed: webhookSubscribed,
                last_synced_at: new Date().toISOString(),
              },
              { onConflict: 'workspace_id,ig_user_id' },
            )
            .select('*')
            .single()

          if (upsertErr || !account) {
            throw new Error(upsertErr?.message ?? 'Failed to save Instagram account')
          }

          const { error: secretErr } = await admin
            .from('instagram_account_secrets')
            .upsert(
              {
                instagram_account_id: account.id,
                encrypted_access_token: encryptedToken,
                token_key_version: 1,
              },
              { onConflict: 'instagram_account_id' },
            )
          if (secretErr) throw new Error(secretErr.message)

          await admin.from('audit_logs').insert({
            workspace_id: targetWorkspaceId,
            actor_user_id: userId,
            action: 'instagram_account.connected',
            resource_type: 'instagram_account',
            resource_id: account.id,
            metadata: { username: p.username, ig_user_id: p.igUserId, mode },
          })

          if (!primaryAccount) primaryAccount = account
        }

        return jsonResponse({ account: primaryAccount, count: profilesToSave.length })
      }

      case 'refresh': {
        await requireWorkspaceRole(admin, workspaceId, userId, ['owner', 'admin'])
        const accountId = String(body.accountId ?? '')
        const { data: account } = await admin
          .from('instagram_accounts')
          .select('*')
          .eq('id', accountId)
          .eq('workspace_id', workspaceId)
          .maybeSingle()

        if (!account) return errorResponse('Instagram account not found', 404)
        if (getAccountMode(account) === 'unified') {
          // System User Access Tokens in Unified Login do not use ig_refresh_token
          const { data: updated } = await admin
            .from('instagram_accounts')
            .update({
              token_last_refreshed_at: new Date().toISOString(),
              status: 'connected',
            })
            .eq('id', accountId)
            .select('*')
            .single()
          return jsonResponse({ account: updated })
        }

        const currentToken = await getDecryptedAccountToken(admin, accountId)
        const refreshed = await refreshLongLivedToken(currentToken)
        const encryptedToken = await encryptSecret(
          refreshed.access_token,
          getEncryptionSecret(),
        )
        const newExpiry = new Date(
          Date.now() + refreshed.expires_in * 1000,
        ).toISOString()

        await admin
          .from('instagram_account_secrets')
          .update({ encrypted_access_token: encryptedToken })
          .eq('instagram_account_id', accountId)

        const { data: updated } = await admin
          .from('instagram_accounts')
          .update({
            token_expires_at: newExpiry,
            token_last_refreshed_at: new Date().toISOString(),
            status: 'connected',
          })
          .eq('id', accountId)
          .select('*')
          .single()

        return jsonResponse({ account: updated })
      }

      case 'sync': {
        await requireWorkspaceRole(admin, workspaceId, userId, [
          'owner',
          'admin',
          'editor',
        ])
        const accountId = String(body.accountId ?? '')
        const { data: account } = await admin
          .from('instagram_accounts')
          .select('*')
          .eq('id', accountId)
          .eq('workspace_id', workspaceId)
          .maybeSingle()
        if (!account) return errorResponse('Instagram account not found', 404)

        const mode = getAccountMode(account)
        const token = await getDecryptedAccountToken(admin, accountId)
        const profile = await fetchInstagramProfile(token, mode, account.ig_user_id)
        const { data: updated } = await admin
          .from('instagram_accounts')
          .update({
            username: profile.username,
            name: profile.name ?? account.name,
            profile_picture_url: profile.profile_picture_url ?? account.profile_picture_url,
            followers_count: profile.followers_count ?? account.followers_count,
            media_count: profile.media_count ?? account.media_count,
            last_synced_at: new Date().toISOString(),
          })
          .eq('id', accountId)
          .select('*')
          .single()

        return jsonResponse({ account: updated })
      }

      case 'media': {
        await requireWorkspaceRole(admin, workspaceId, userId, [
          'owner',
          'admin',
          'editor',
          'viewer',
        ])
        const accountId = String(body.accountId ?? '')
        const { data: account } = await admin
          .from('instagram_accounts')
          .select('*')
          .eq('id', accountId)
          .eq('workspace_id', workspaceId)
          .maybeSingle()
        if (!account) return errorResponse('Instagram account not found', 404)

        const mode = getAccountMode(account)
        const token = await getDecryptedAccountToken(admin, accountId)
        const media = await fetchInstagramMedia(
          token,
          Number(body.limit ?? 25),
          mode,
          account.ig_user_id,
        )
        return jsonResponse({ media })
      }

      case 'comments': {
        await requireWorkspaceRole(admin, workspaceId, userId, [
          'owner',
          'admin',
          'editor',
          'viewer',
        ])
        const accountId = String(body.accountId ?? '')
        const mediaId = String(body.mediaId ?? '')
        if (!mediaId) return errorResponse('mediaId is required', 400)
        const { data: account } = await admin
          .from('instagram_accounts')
          .select('*')
          .eq('id', accountId)
          .eq('workspace_id', workspaceId)
          .maybeSingle()
        if (!account) return errorResponse('Instagram account not found', 404)

        const mode = getAccountMode(account)
        const token = await getDecryptedAccountToken(admin, accountId)
        const comments = await fetchMediaComments(token, mediaId, 50, mode)
        return jsonResponse({ comments })
      }

      case 'sync_comments': {
        await requireWorkspaceRole(admin, workspaceId, userId, [
          'owner',
          'admin',
          'editor',
        ])
        const automationId = body.automationId ? String(body.automationId) : null

        let targetAccounts: Array<Record<string, unknown>> = []
        let targetMediaId: string | null = null

        if (automationId) {
          const { data: automation } = await admin
            .from('automations')
            .select('id, instagram_account_id, simple_config')
            .eq('id', automationId)
            .eq('workspace_id', workspaceId)
            .maybeSingle()

          if (!automation) {
            return errorResponse('Automation not found', 404)
          }

          const simpleConfig = (automation.simple_config ?? {}) as Record<
            string,
            unknown
          >
          targetMediaId = simpleConfig.targetMediaId
            ? String(simpleConfig.targetMediaId).trim() || null
            : null

          const { data: acc } = await admin
            .from('instagram_accounts')
            .select('*')
            .eq('id', automation.instagram_account_id)
            .eq('workspace_id', workspaceId)
            .eq('status', 'connected')
            .maybeSingle()

          if (!acc) {
            return errorResponse(
              'Connected Instagram account not found for this automation',
              400,
            )
          }
          targetAccounts = [acc]
        } else {
          const { data: accounts } = await admin
            .from('instagram_accounts')
            .select('*')
            .eq('workspace_id', workspaceId)
            .eq('status', 'connected')
          targetAccounts = accounts ?? []
        }

        if (targetAccounts.length === 0) {
          return jsonResponse({
            scannedMedia: 0,
            totalCommentsSeen: 0,
            skippedSelf: 0,
            skippedReplies: 0,
            skippedDuplicate: 0,
            queued: 0,
            executed: 0,
            mediaDebug: [],
          })
        }

        const supabaseUrl = Deno.env.get('SUPABASE_URL')?.replace(/\/+$/, '') ?? ''
        const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
        let scannedMedia = 0
        let totalCommentsSeen = 0
        let skippedSelf = 0
        let skippedReplies = 0
        let skippedDuplicate = 0
        let queued = 0
        let executed = 0
        const mediaDebug: Array<{
          id: string
          caption: string
          productType: string
          reportedCommentsCount: number
          fetchedComments: number
          sampleTexts: string[]
        }> = []

        for (const account of targetAccounts) {
          const mode = getAccountMode(account as { account_type?: string | null })
          const token = await getDecryptedAccountToken(admin, String(account.id))
          const mediaItems = targetMediaId
            ? [await fetchSingleMedia(token, targetMediaId, mode)]
            : await fetchInstagramMedia(
                token,
                automationId ? 10 : 25,
                mode,
                String(account.ig_user_id),
              )

          for (const item of mediaItems) {
            const mediaId = String(item.id ?? '')
            if (!mediaId) continue
            scannedMedia += 1

            const comments = await fetchMediaComments(token, mediaId, 50, mode)
            totalCommentsSeen += comments.length

            const reportedCount = Number(item.comments_count ?? 0)
            if (reportedCount > 0 || comments.length > 0 || mediaDebug.length < 3) {
              mediaDebug.push({
                id: mediaId,
                caption: String(item.caption ?? '').slice(0, 40),
                productType: String(item.media_product_type ?? item.media_type ?? ''),
                reportedCommentsCount: reportedCount,
                fetchedComments: comments.length,
                sampleTexts: comments.slice(0, 3).map((cm) => {
                  const f = (cm.from ?? {}) as Record<string, unknown>
                  const u = f.username ?? cm.username ?? 'unknown'
                  return `@${String(u)}: ${String(cm.text ?? '').slice(0, 30)}`
                }),
              })
            }

            for (const c of comments) {
              const commentId = c.id ? String(c.id) : ''
              if (!commentId) continue
              if (c.parent_id) {
                skippedReplies += 1
                continue
              }

              const from = (c.from ?? {}) as Record<string, unknown>
              const fromId = String(from.id ?? '')
              const fromUsername = from.username
                ? String(from.username)
                : c.username
                  ? String(c.username)
                  : null
              const isSelf =
                fromId === String(account.ig_user_id) ||
                fromId === String(account.ig_scoped_id ?? '') ||
                (fromUsername &&
                  fromUsername.toLowerCase() ===
                    String(account.username).toLowerCase())

              if (isSelf) {
                skippedSelf += 1
                continue
              }

              const createdAt = c.timestamp
                ? new Date(String(c.timestamp)).toISOString()
                : new Date().toISOString()

              const mediaProductType = item.media_product_type
                ? String(item.media_product_type)
                : null

              const { matches } = await findMatchingTriggersForEvent(admin, {
                workspaceId,
                instagramAccountId: String(account.id),
                eventType: 'comment_created',
                text: String(c.text ?? ''),
                mediaId,
                mediaProductType,
                onlyAutomationId: automationId ?? null,
              })
              if (matches.length === 0) {
                continue
              }

              const { data: inserted, error: insErr } = await admin
                .from('webhook_events')
                .insert({
                  workspace_id: workspaceId,
                  instagram_account_id: account.id,
                  ig_account_external_id: account.ig_user_id,
                  event_type: 'comment_created',
                  external_event_id: commentId,
                  payload: {},
                  normalized_event: {
                    commentId,
                    parentId: null,
                    text: String(c.text ?? ''),
                    mediaId,
                    mediaProductType,
                    senderIgUserId: fromId,
                    senderUsername: fromUsername,
                    isSelfComment: false,
                    createdAt,
                  },
                  status: 'pending',
                })
                .select('id')
                .maybeSingle()

              if (insErr) {
                if (insErr.code === '23505') {
                  skippedDuplicate += 1
                } else {
                  console.error('sync_comments insert error:', insErr)
                }
                continue
              }

              if (inserted?.id) {
                queued += 1
                if (supabaseUrl && serviceKey) {
                  const execRes = await fetch(
                    `${supabaseUrl}/functions/v1/automation-executor`,
                    {
                      method: 'POST',
                      headers: {
                        'Content-Type': 'application/json',
                        Authorization: `Bearer ${serviceKey}`,
                        'x-internal-executor-key': serviceKey,
                      },
                      body: JSON.stringify({ webhookEventId: inserted.id }),
                    },
                  )
                  if (execRes.ok) {
                    const execJson = (await execRes.json()) as {
                      results?: Array<{ status?: string }>
                    }
                    if (
                      execJson.results?.some((r) => r.status === 'succeeded')
                    ) {
                      executed += 1
                    }
                  }
                }
              }
            }
          }
        }

        return jsonResponse({
          scannedMedia,
          totalCommentsSeen,
          skippedSelf,
          skippedReplies,
          skippedDuplicate,
          queued,
          executed,
          mediaDebug: mediaDebug.slice(0, 8),
        })
      }

      case 'reply_comment': {
        await requireWorkspaceRole(admin, workspaceId, userId, [
          'owner',
          'admin',
          'editor',
        ])
        const accountId = String(body.accountId ?? '')
        const commentId = String(body.commentId ?? '')
        const message = String(body.message ?? '').trim()
        if (!commentId || !message) {
          return errorResponse('commentId and message are required', 400)
        }
        const { data: account } = await admin
          .from('instagram_accounts')
          .select('*')
          .eq('id', accountId)
          .eq('workspace_id', workspaceId)
          .maybeSingle()
        if (!account) return errorResponse('Instagram account not found', 404)

        const token = await getDecryptedAccountToken(admin, accountId)
        const result = await sendPublicCommentReply({
          accessToken: token,
          commentId,
          message,
          mode: getAccountMode(account),
        })
        return jsonResponse({ result })
      }

      case 'send_dm': {
        await requireWorkspaceRole(admin, workspaceId, userId, [
          'owner',
          'admin',
          'editor',
        ])
        const conversationId = String(body.conversationId ?? '')
        const text = String(body.text ?? '').trim()
        if (!conversationId || !text) {
          return errorResponse('conversationId and text are required', 400)
        }

        const { data: conv } = await admin
          .from('conversations')
          .select('*, contact:contacts(*), instagram_account:instagram_accounts(*)')
          .eq('id', conversationId)
          .eq('workspace_id', workspaceId)
          .maybeSingle()

        if (!conv) return errorResponse('Conversation not found', 404)

        const account = conv.instagram_account
        const contact = conv.contact

        if (!conv.window_expires_at || new Date(conv.window_expires_at).getTime() <= Date.now()) {
          return errorResponse(
            'The 24-hour Meta Instagram messaging window has expired for this conversation.',
            403,
            'WINDOW_EXPIRED',
          )
        }
        const quota = await reserveDmQuota(admin, workspaceId, userId)
        if (!quota.allowed) {
          return errorResponse(
            `Hard limit reached (${quota.dmsSent}/${quota.dmLimit} DMs used). Self-host from GitHub to remove this limit.`,
            403,
            'DM_HARD_LIMIT_REACHED',
          )
        }

        const token = await getDecryptedAccountToken(admin, account.id)
        let sent: Awaited<ReturnType<typeof sendDirectMessage>>
        try {
          sent = await sendDirectMessage({
            accessToken: token,
            igUserId: account.ig_user_id,
            recipientIgsid: contact.ig_user_id,
            text,
            mode: getAccountMode(account),
          })
        } catch (sendErr) {
          await refundDmQuota(admin, quota.userId)
          throw sendErr
        }

        const { data: msg } = await admin
          .from('conversation_messages')
          .insert({
            workspace_id: workspaceId,
            conversation_id: conversationId,
            external_message_id: sent.message_id || null,
            direction: 'outbound',
            message_type: 'text',
            body: text,
            sent_by_user_id: userId,
            status: 'sent',
          })
          .select('*')
          .single()

        await admin
          .from('conversations')
          .update({
            last_message_preview: text.slice(0, 140),
            last_message_at: new Date().toISOString(),
            unread_count: 0,
          })
          .eq('id', conversationId)

        return jsonResponse({ message: msg })
      }

      case 'disconnect': {
        await requireWorkspaceRole(admin, workspaceId, userId, ['owner', 'admin'])
        const accountId = String(body.accountId ?? '')
        if (!accountId) return errorResponse('accountId is required', 400)

        await admin
          .from('instagram_account_secrets')
          .delete()
          .eq('instagram_account_id', accountId)

        const { data: updated, error: updErr } = await admin
          .from('instagram_accounts')
          .update({
            status: 'disconnected',
            webhook_subscribed: false,
            token_expires_at: null,
          })
          .eq('id', accountId)
          .eq('workspace_id', workspaceId)
          .select('*')
          .single()

        if (updErr) throw new Error(updErr.message)

        await admin.from('audit_logs').insert({
          workspace_id: workspaceId,
          actor_user_id: userId,
          action: 'instagram_account.disconnected',
          resource_type: 'instagram_account',
          resource_id: accountId,
        })

        return jsonResponse({ account: updated })
      }

      case 'delete': {
        await requireWorkspaceRole(admin, workspaceId, userId, ['owner', 'admin'])
        const accountId = String(body.accountId ?? '')
        if (!accountId) return errorResponse('accountId is required', 400)

        const { data: account } = await admin
          .from('instagram_accounts')
          .select('id, username, workspace_id')
          .eq('id', accountId)
          .eq('workspace_id', workspaceId)
          .maybeSingle()

        if (!account) return errorResponse('Instagram account not found', 404)

        await admin
          .from('instagram_account_secrets')
          .delete()
          .eq('instagram_account_id', accountId)

        const { error: delErr } = await admin
          .from('instagram_accounts')
          .delete()
          .eq('id', accountId)
          .eq('workspace_id', workspaceId)

        if (delErr) throw new Error(delErr.message)

        const { count: remainingAccounts } = await admin
          .from('instagram_accounts')
          .select('id', { count: 'exact', head: true })
          .eq('workspace_id', workspaceId)

        let deletedWorkspace = false

        if ((remainingAccounts ?? 0) === 0) {
          const { data: workspace } = await admin
            .from('workspaces')
            .select('id, name, owner_id')
            .eq('id', workspaceId)
            .maybeSingle()

          const { count: userWorkspaceCount } = await admin
            .from('workspace_members')
            .select('id', { count: 'exact', head: true })
            .eq('user_id', userId)

          if (
            workspace &&
            workspace.owner_id === userId &&
            (userWorkspaceCount ?? 0) > 1
          ) {
            const { error: wsDelErr } = await admin
              .from('workspaces')
              .delete()
              .eq('id', workspaceId)
            if (wsDelErr) throw new Error(wsDelErr.message)
            deletedWorkspace = true
          } else if (workspace && workspace.name === `@${account.username}`) {
            await admin
              .from('workspaces')
              .update({ name: 'Default Workspace' })
              .eq('id', workspaceId)
          }
        }

        if (!deletedWorkspace) {
          await admin.from('audit_logs').insert({
            workspace_id: workspaceId,
            actor_user_id: userId,
            action: 'instagram_account.deleted',
            resource_type: 'instagram_account',
            resource_id: accountId,
            metadata: { username: account.username },
          })
        }

        return jsonResponse({
          deleted: true,
          deletedWorkspace,
          accountId,
        })
      }

      default:
        return errorResponse(`Unsupported action: ${action}`, 400)
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unexpected server error'
    const status = message.includes('Forbidden')
      ? 403
      : message.includes('authorization') || message.includes('session')
        ? 401
        : 400
    return errorResponse(message, status)
  }
})
