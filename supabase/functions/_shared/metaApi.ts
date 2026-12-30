// Official Meta Instagram Platform API Client
// Supports both:
//   1. Unified Login (Facebook Login for Business / System User Access Token via graph.facebook.com)
//   2. Standalone Instagram Login (graph.instagram.com)

export const INSTAGRAM_LOGIN_SCOPES = [
  'instagram_business_basic',
  'instagram_business_manage_comments',
  'instagram_business_manage_messages',
] as const

export type MetaAuthMode = 'unified' | 'instagram_login'

export function getGraphApiVersion(): string {
  return Deno.env.get('META_GRAPH_API_VERSION') ?? 'v27.0'
}

export function getGraphBaseUrl(mode: MetaAuthMode): string {
  const v = getGraphApiVersion()
  return mode === 'unified'
    ? `https://graph.facebook.com/${v}`
    : `https://graph.instagram.com/${v}`
}

export function buildAuthorizeUrl(params: {
  mode: MetaAuthMode
  clientId: string
  redirectUri: string
  state: string
  configId?: string
  scopes?: readonly string[]
}): string {
  if (params.mode === 'unified') {
    if (!params.configId) {
      throw new Error('META_LOGIN_CONFIG_ID is required for Meta Unified Login')
    }
    const v = getGraphApiVersion()
    const url = new URL(`https://www.facebook.com/${v}/dialog/oauth`)
    url.searchParams.set('client_id', params.clientId)
    url.searchParams.set('config_id', params.configId)
    url.searchParams.set('redirect_uri', params.redirectUri)
    url.searchParams.set('response_type', 'code')
    url.searchParams.set('display', 'popup')
    url.searchParams.set('prompt', 'login')
    url.searchParams.set('state', params.state)
    return url.toString()
  }

  const url = new URL('https://www.instagram.com/oauth/authorize')
  url.searchParams.set('force_reauth', 'true')
  url.searchParams.set('enable_fb_login', '0')
  url.searchParams.set('client_id', params.clientId)
  url.searchParams.set('redirect_uri', params.redirectUri)
  url.searchParams.set('response_type', 'code')
  url.searchParams.set(
    'scope',
    (params.scopes ?? INSTAGRAM_LOGIN_SCOPES).join(','),
  )
  url.searchParams.set('state', params.state)
  return url.toString()
}

export async function exchangeUnifiedCodeForToken(params: {
  clientId: string
  clientSecret: string
  redirectUri: string
  code: string
}): Promise<{ access_token: string; expires_in?: number }> {
  const v = getGraphApiVersion()
  const url = new URL(`https://graph.facebook.com/${v}/oauth/access_token`)
  url.searchParams.set('client_id', params.clientId)
  url.searchParams.set('client_secret', params.clientSecret)
  url.searchParams.set('redirect_uri', params.redirectUri)
  url.searchParams.set('code', params.code)

  const res = await fetch(url.toString())
  const data = await res.json()
  if (!res.ok || !data.access_token) {
    throw new Error(
      data.error?.message ?? data.error_message ?? 'Unified Login code exchange failed',
    )
  }
  return {
    access_token: String(data.access_token),
    expires_in: data.expires_in ? Number(data.expires_in) : undefined,
  }
}

export async function exchangeCodeForShortLivedToken(params: {
  clientId: string
  clientSecret: string
  redirectUri: string
  code: string
}): Promise<{ access_token: string; user_id: string }> {
  const body = new URLSearchParams({
    client_id: params.clientId,
    client_secret: params.clientSecret,
    grant_type: 'authorization_code',
    redirect_uri: params.redirectUri,
    code: params.code,
  })

  const res = await fetch('https://api.instagram.com/oauth/access_token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  })

  const data = await res.json()
  if (!res.ok || !data.access_token) {
    throw new Error(
      data.error_message ?? data.error?.message ?? 'OAuth code exchange failed',
    )
  }
  return {
    access_token: String(data.access_token),
    user_id: String(data.user_id ?? ''),
  }
}

export async function exchangeForLongLivedToken(params: {
  clientSecret: string
  shortLivedToken: string
}): Promise<{ access_token: string; expires_in: number }> {
  const url = new URL('https://graph.instagram.com/access_token')
  url.searchParams.set('grant_type', 'ig_exchange_token')
  url.searchParams.set('client_secret', params.clientSecret)
  url.searchParams.set('access_token', params.shortLivedToken)

  const res = await fetch(url.toString())
  const data = await res.json()
  if (!res.ok || !data.access_token) {
    const rawMsg = String(data.error?.message ?? 'Long-lived token exchange failed')
    if (rawMsg.toLowerCase().includes('unsupported request')) {
      throw new Error(
        'Instagram rejected this account ("Unsupported request - method type: get"). Ensure the Instagram account is a Business or Creator account (not Personal), and until Meta App Review is approved, add it as an Instagram Tester in the Meta App Dashboard and accept the invite in Instagram.',
      )
    }
    throw new Error(rawMsg)
  }
  return {
    access_token: String(data.access_token),
    expires_in: Number(data.expires_in ?? 5184000),
  }
}

export async function refreshLongLivedToken(
  longLivedToken: string,
): Promise<{ access_token: string; expires_in: number }> {
  const url = new URL('https://graph.instagram.com/refresh_access_token')
  url.searchParams.set('grant_type', 'ig_refresh_token')
  url.searchParams.set('access_token', longLivedToken)

  const res = await fetch(url.toString())
  const data = await res.json()
  if (!res.ok || !data.access_token) {
    throw new Error(data.error?.message ?? 'Token refresh failed')
  }
  return {
    access_token: String(data.access_token),
    expires_in: Number(data.expires_in ?? 5184000),
  }
}

export interface InstagramProfileInfo {
  id: string
  user_id?: string
  username: string
  name?: string
  account_type?: string
  profile_picture_url?: string
  followers_count?: number
  media_count?: number
}

export async function fetchUnifiedInstagramAccounts(
  accessToken: string,
): Promise<InstagramProfileInfo[]> {
  const base = getGraphBaseUrl('unified')
  const meUrl = new URL(`${base}/me`)
  meUrl.searchParams.set('fields', 'id,client_business_id')
  meUrl.searchParams.set('access_token', accessToken)

  const meRes = await fetch(meUrl.toString())
  const meData = await meRes.json()
  if (!meRes.ok) {
    throw new Error(meData.error?.message ?? 'Failed to inspect Unified Login business user')
  }

  const accounts: InstagramProfileInfo[] = []

  // 1. Direct Instagram assets assigned to the Business Portfolio (no Facebook Page required)
  if (meData.client_business_id) {
    const bizUrl = new URL(
      `${base}/${encodeURIComponent(String(meData.client_business_id))}/instagram_accounts`,
    )
    bizUrl.searchParams.set(
      'fields',
      'id,username,name,profile_picture_url,followers_count,media_count',
    )
    bizUrl.searchParams.set('access_token', accessToken)
    const bizRes = await fetch(bizUrl.toString())
    const bizData = await bizRes.json()
    if (bizRes.ok && Array.isArray(bizData.data)) {
      for (const item of bizData.data) {
        if (item.id && item.username) {
          accounts.push({
            id: String(item.id),
            user_id: String(item.id),
            username: String(item.username),
            name: item.name ? String(item.name) : undefined,
            account_type: 'UNIFIED_BUSINESS',
            profile_picture_url: item.profile_picture_url
              ? String(item.profile_picture_url)
              : undefined,
            followers_count: Number(item.followers_count ?? 0),
            media_count: Number(item.media_count ?? 0),
          })
        }
      }
    }
  }

  // 2. Fallback: /me/assigned_instagram_accounts
  if (accounts.length === 0) {
    const assignedUrl = new URL(`${base}/me/assigned_instagram_accounts`)
    assignedUrl.searchParams.set(
      'fields',
      'id,username,name,profile_picture_url,followers_count,media_count',
    )
    assignedUrl.searchParams.set('access_token', accessToken)
    const assignedRes = await fetch(assignedUrl.toString())
    const assignedData = await assignedRes.json()
    if (assignedRes.ok && Array.isArray(assignedData.data)) {
      for (const item of assignedData.data) {
        if (item.id && item.username) {
          accounts.push({
            id: String(item.id),
            user_id: String(item.id),
            username: String(item.username),
            name: item.name ? String(item.name) : undefined,
            account_type: 'UNIFIED_BUSINESS',
            profile_picture_url: item.profile_picture_url
              ? String(item.profile_picture_url)
              : undefined,
            followers_count: Number(item.followers_count ?? 0),
            media_count: Number(item.media_count ?? 0),
          })
        }
      }
    }
  }

  // 3. Fallback: Facebook Page-linked instagram_business_account
  if (accounts.length === 0) {
    const pagesUrl = new URL(`${base}/me/accounts`)
    pagesUrl.searchParams.set(
      'fields',
      'instagram_business_account{id,username,name,profile_picture_url,followers_count,media_count}',
    )
    pagesUrl.searchParams.set('access_token', accessToken)
    const pagesRes = await fetch(pagesUrl.toString())
    const pagesData = await pagesRes.json()
    if (pagesRes.ok && Array.isArray(pagesData.data)) {
      for (const page of pagesData.data) {
        const ig = page.instagram_business_account
        if (ig?.id && ig?.username) {
          accounts.push({
            id: String(ig.id),
            user_id: String(ig.id),
            username: String(ig.username),
            name: ig.name ? String(ig.name) : undefined,
            account_type: 'UNIFIED_BUSINESS',
            profile_picture_url: ig.profile_picture_url
              ? String(ig.profile_picture_url)
              : undefined,
            followers_count: Number(ig.followers_count ?? 0),
            media_count: Number(ig.media_count ?? 0),
          })
        }
      }
    }
  }

  if (accounts.length === 0) {
    throw new Error(
      'No Instagram Professional account was shared during Meta Unified Login. Ensure you selected an Instagram account in the Meta dialog.',
    )
  }

  return accounts
}

export async function fetchInstagramProfile(
  accessToken: string,
  mode: MetaAuthMode = 'instagram_login',
  igUserId?: string,
): Promise<InstagramProfileInfo> {
  const base = getGraphBaseUrl(mode)
  const target = mode === 'unified' && igUserId ? encodeURIComponent(igUserId) : 'me'
  const url = new URL(`${base}/${target}`)
  url.searchParams.set(
    'fields',
    mode === 'unified'
      ? 'id,username,name,profile_picture_url,followers_count,media_count'
      : 'id,user_id,username,name,account_type,profile_picture_url,followers_count,media_count',
  )
  url.searchParams.set('access_token', accessToken)

  const res = await fetch(url.toString())
  const data = await res.json()
  if (!res.ok || !data.username) {
    const rawMsg = String(data.error?.message ?? 'Failed to fetch Instagram profile')
    if (rawMsg.toLowerCase().includes('unsupported request')) {
      throw new Error(
        'Instagram rejected profile access ("Unsupported request - method type: get"). Ensure the Instagram account is a Business or Creator account (not Personal), and until Meta App Review is approved, add it as an Instagram Tester in the Meta App Dashboard and accept the invite in Instagram.',
      )
    }
    throw new Error(rawMsg)
  }
  return data as InstagramProfileInfo
}

export async function fetchInstagramMedia(
  accessToken: string,
  limit = 25,
  mode: MetaAuthMode = 'instagram_login',
  igUserId?: string,
) {
  const base = getGraphBaseUrl(mode)
  const target = mode === 'unified' && igUserId ? encodeURIComponent(igUserId) : 'me'
  const url = new URL(`${base}/${target}/media`)
  url.searchParams.set(
    'fields',
    'id,caption,media_type,media_product_type,media_url,thumbnail_url,permalink,timestamp,comments_count',
  )
  url.searchParams.set('limit', String(limit))
  url.searchParams.set('access_token', accessToken)

  const res = await fetch(url.toString())
  const data = await res.json()
  if (!res.ok) {
    throw new Error(data.error?.message ?? 'Failed to fetch Instagram media')
  }
  return (data.data ?? []) as Array<Record<string, unknown>>
}

export async function fetchSingleMedia(
  accessToken: string,
  mediaId: string,
  mode: MetaAuthMode = 'instagram_login',
): Promise<Record<string, unknown>> {
  const base = getGraphBaseUrl(mode)
  const url = new URL(`${base}/${encodeURIComponent(mediaId)}`)
  url.searchParams.set(
    'fields',
    'id,caption,media_type,media_product_type,media_url,thumbnail_url,permalink,timestamp,comments_count',
  )
  url.searchParams.set('access_token', accessToken)

  const res = await fetch(url.toString())
  const data = await res.json()
  if (!res.ok) {
    throw new Error(data.error?.message ?? 'Failed to fetch media details')
  }
  return data as Record<string, unknown>
}

export async function fetchMediaComments(
  accessToken: string,
  mediaId: string,
  limit = 50,
  mode: MetaAuthMode = 'instagram_login',
) {
  const base = getGraphBaseUrl(mode)
  const url = new URL(`${base}/${encodeURIComponent(mediaId)}/comments`)
  url.searchParams.set('fields', 'id,text,username,timestamp,from')
  url.searchParams.set('limit', String(limit))
  url.searchParams.set('access_token', accessToken)

  const res = await fetch(url.toString())
  const data = await res.json()
  if (!res.ok) {
    throw new Error(data.error?.message ?? 'Failed to fetch media comments')
  }
  return (data.data ?? []) as Array<Record<string, unknown>>
}

export async function sendPublicCommentReply(params: {
  accessToken: string
  commentId: string
  message: string
  mode?: MetaAuthMode
}): Promise<{ id: string }> {
  const base = getGraphBaseUrl(params.mode ?? 'instagram_login')
  const url = `${base}/${encodeURIComponent(params.commentId)}/replies`
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${params.accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ message: params.message }),
  })
  const data = await res.json()
  if (!res.ok) {
    throw new Error(data.error?.message ?? 'Failed to reply to comment')
  }
  return { id: String(data.id ?? '') }
}

export type MessageButtonConfig =
  | { type?: 'web_url'; title: string; url: string }
  | { type: 'postback'; title: string; payload: string }

export type LinkButtonConfig = MessageButtonConfig

export interface SendMessageResult {
  message_id: string
  recipient_id?: string
  deliveryMode: 'button' | 'quick_reply' | 'text' | 'text_fallback'
}

async function sendInstagramMessage(params: {
  accessToken: string
  igUserId: string
  recipient: { comment_id: string } | { id: string }
  text: string
  button?: MessageButtonConfig | null
  fallbackText?: string
  mode?: MetaAuthMode
  defaultError: string
}): Promise<SendMessageResult> {
  const base = getGraphBaseUrl(params.mode ?? 'instagram_login')
  const url = `${base}/${encodeURIComponent(params.igUserId)}/messages`

  const postPayload = async (message: Record<string, unknown>) => {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${params.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        recipient: params.recipient,
        message,
      }),
    })
    const data = await res.json()
    return { res, data }
  }

  if (params.button) {
    const buttonText =
      (params.text.trim() || 'Tap the button below to continue:').slice(0, 640)
    const buttonTitle =
      (params.button.title.trim() || 'Open Link').slice(0, 20)

    const metaButton =
      params.button.type === 'postback'
        ? {
            type: 'postback',
            title: buttonTitle,
            payload: params.button.payload,
          }
        : {
            type: 'web_url',
            url: params.button.url,
            title: buttonTitle,
          }

    const { res, data } = await postPayload({
      attachment: {
        type: 'template',
        payload: {
          template_type: 'button',
          text: buttonText,
          buttons: [metaButton],
        },
      },
    })

    if (res.ok) {
      return {
        message_id: String(data.message_id ?? data.id ?? ''),
        recipient_id: data.recipient_id ? String(data.recipient_id) : undefined,
        deliveryMode: 'button',
      }
    }

    const subcode = Number(data.error?.error_subcode ?? 0)
    const errMessage = String(data.error?.message ?? params.defaultError)
    console.warn('Meta Button Template send failed, attempting fallback:', {
      code: data.error?.code,
      subcode,
      errMessage,
    })

    if (params.button.type === 'postback') {
      const qrRetry = await postPayload({
        text: buttonText,
        quick_replies: [
          {
            content_type: 'text',
            title: buttonTitle,
            payload: params.button.payload,
          },
        ],
      })
      if (qrRetry.res.ok) {
        return {
          message_id: String(qrRetry.data.message_id ?? qrRetry.data.id ?? ''),
          recipient_id: qrRetry.data.recipient_id
            ? String(qrRetry.data.recipient_id)
            : undefined,
          deliveryMode: 'quick_reply',
        }
      }
      if (subcode === 1545133) {
        throw new Error(
          'Meta blocked the interactive Opening DM on this initial private reply (error 1545133 — commenter may not follow this account). Disable "An opening DM" and switch Link Display Style to "Formatted Text" for non-followers.',
        )
      }
      throw new Error(String(qrRetry.data.error?.message ?? errMessage))
    }

    const fallback = (
      params.fallbackText ?? `${buttonText}\n\n${params.button.url}`
    ).trim()
    const retry = await postPayload({ text: fallback })
    if (retry.res.ok) {
      return {
        message_id: String(retry.data.message_id ?? retry.data.id ?? ''),
        recipient_id: retry.data.recipient_id
          ? String(retry.data.recipient_id)
          : undefined,
        deliveryMode: 'text_fallback',
      }
    }

    if (subcode === 1545133) {
      throw new Error(
        'Meta blocked the Button Template on this initial private reply (error 1545133 — commenter may not follow this account). Switch Link Format to "Formatted Text" on this automation to reply to non-followers.',
      )
    }

    throw new Error(String(retry.data.error?.message ?? errMessage))
  }

  const { res, data } = await postPayload({ text: params.text })
  if (!res.ok) {
    throw new Error(data.error?.message ?? params.defaultError)
  }
  return {
    message_id: String(data.message_id ?? data.id ?? ''),
    recipient_id: data.recipient_id ? String(data.recipient_id) : undefined,
    deliveryMode: 'text',
  }
}

export async function sendPrivateCommentReply(params: {
  accessToken: string
  igUserId: string
  commentId: string
  text: string
  button?: LinkButtonConfig | null
  fallbackText?: string
  mode?: MetaAuthMode
}): Promise<SendMessageResult> {
  return sendInstagramMessage({
    accessToken: params.accessToken,
    igUserId: params.igUserId,
    recipient: { comment_id: params.commentId },
    text: params.text,
    button: params.button,
    fallbackText: params.fallbackText,
    mode: params.mode,
    defaultError: 'Failed to send private comment reply',
  })
}

export async function sendDirectMessage(params: {
  accessToken: string
  igUserId: string
  recipientIgsid: string
  text: string
  button?: LinkButtonConfig | null
  fallbackText?: string
  mode?: MetaAuthMode
}): Promise<SendMessageResult> {
  return sendInstagramMessage({
    accessToken: params.accessToken,
    igUserId: params.igUserId,
    recipient: { id: params.recipientIgsid },
    text: params.text,
    button: params.button,
    fallbackText: params.fallbackText,
    mode: params.mode,
    defaultError: 'Failed to send direct message',
  })
}

export async function subscribeAppToWebhooks(params: {
  accessToken: string
  igUserId: string
  subscribedFields?: string[]
  mode?: MetaAuthMode
}): Promise<boolean> {
  const base = getGraphBaseUrl(params.mode ?? 'instagram_login')
  const attemptSubscribe = async (fields: string[]) => {
    const url = new URL(`${base}/${encodeURIComponent(params.igUserId)}/subscribed_apps`)
    url.searchParams.set('subscribed_fields', fields.join(','))
    url.searchParams.set('access_token', params.accessToken)
    const res = await fetch(url.toString(), { method: 'POST' })
    if (!res.ok) return false
    const data = await res.json()
    return Boolean(data.success)
  }

  if (params.subscribedFields) {
    return attemptSubscribe(params.subscribedFields)
  }

  const okWithPostbacks = await attemptSubscribe([
    'comments',
    'messages',
    'messaging_postbacks',
  ])
  if (okWithPostbacks) return true
  return attemptSubscribe(['comments', 'messages'])
}
