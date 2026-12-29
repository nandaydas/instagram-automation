import { env } from '@/lib/env'
import { extractEdgeFunctionError } from '@/lib/edgeFunctionError'
import { supabase } from '@/lib/supabase'
import type { InstagramAccount } from '@/types/domain'

export interface InstagramMediaItem {
  id: string
  caption?: string
  media_type?: string
  media_product_type?: string
  media_url?: string
  thumbnail_url?: string
  permalink?: string
  timestamp?: string
}

async function invokeOAuthFunction<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke('instagram-oauth', {
    body,
  })
  if (error) {
    throw new Error(
      await extractEdgeFunctionError(error, 'Instagram API request failed'),
    )
  }
  if (data && typeof data === 'object' && 'error' in data) {
    throw new Error(String((data as { error: string }).error))
  }
  return data as T
}

export async function listInstagramAccounts(
  workspaceId: string,
): Promise<InstagramAccount[]> {
  const { data, error } = await supabase
    .from('instagram_accounts')
    .select('*')
    .eq('workspace_id', workspaceId)
    .order('created_at', { ascending: false })

  if (error) throw error
  return (data ?? []) as InstagramAccount[]
}

const OAUTH_RETURN_KEY = 'socialflow.oauthReturnTo'

export function setInstagramOAuthReturnPath(path?: string) {
  if (typeof window === 'undefined' || !path) return
  if (path.startsWith('/') && !path.startsWith('/oauth')) {
    window.sessionStorage.setItem(OAUTH_RETURN_KEY, path)
  }
}

export function consumeInstagramOAuthReturnPath(fallback = '/accounts'): string {
  if (typeof window === 'undefined') return fallback
  const saved = window.sessionStorage.getItem(OAUTH_RETURN_KEY)
  window.sessionStorage.removeItem(OAUTH_RETURN_KEY)
  if (saved && saved.startsWith('/') && !saved.startsWith('/oauth')) {
    return saved
  }
  return fallback
}

export async function startInstagramOAuth(
  workspaceId: string,
  returnTo?: string,
): Promise<string> {
  if (returnTo) {
    setInstagramOAuthReturnPath(returnTo)
  }
  const redirectUri = `${env.appUrl}/oauth/instagram/callback`
  const res = await invokeOAuthFunction<{ authorizeUrl: string }>({
    action: 'start',
    workspaceId,
    redirectUri,
  })
  return res.authorizeUrl
}

export async function exchangeInstagramOAuthCode(params: {
  workspaceId: string
  code: string
  state: string
}): Promise<InstagramAccount> {
  const res = await invokeOAuthFunction<{ account: InstagramAccount }>({
    action: 'exchange',
    workspaceId: params.workspaceId,
    code: params.code,
    state: params.state,
  })
  return res.account
}

export async function refreshInstagramToken(
  workspaceId: string,
  accountId: string,
): Promise<InstagramAccount> {
  const res = await invokeOAuthFunction<{ account: InstagramAccount }>({
    action: 'refresh',
    workspaceId,
    accountId,
  })
  return res.account
}

export async function syncInstagramAccount(
  workspaceId: string,
  accountId: string,
): Promise<InstagramAccount> {
  const res = await invokeOAuthFunction<{ account: InstagramAccount }>({
    action: 'sync',
    workspaceId,
    accountId,
  })
  return res.account
}

export async function fetchAccountMedia(
  workspaceId: string,
  accountId: string,
): Promise<InstagramMediaItem[]> {
  const res = await invokeOAuthFunction<{ media: InstagramMediaItem[] }>({
    action: 'media',
    workspaceId,
    accountId,
  })
  return res.media ?? []
}

export async function disconnectInstagramAccount(
  workspaceId: string,
  accountId: string,
): Promise<InstagramAccount> {
  const res = await invokeOAuthFunction<{ account: InstagramAccount }>({
    action: 'disconnect',
    workspaceId,
    accountId,
  })
  return res.account
}

export async function deleteInstagramAccount(
  workspaceId: string,
  accountId: string,
): Promise<{ deleted: boolean; deletedWorkspace: boolean; accountId: string }> {
  return invokeOAuthFunction({
    action: 'delete',
    workspaceId,
    accountId,
  })
}

export interface CommentSyncResult {
  scannedMedia: number
  totalCommentsSeen: number
  skippedSelf: number
  skippedReplies: number
  skippedDuplicate: number
  queued: number
  executed: number
  mediaDebug?: Array<{
    id: string
    caption: string
    productType: string
    reportedCommentsCount: number
    fetchedComments: number
    sampleTexts: string[]
  }>
}

export async function syncRecentComments(
  workspaceId: string,
  automationId?: string,
): Promise<CommentSyncResult> {
  return invokeOAuthFunction({
    action: 'sync_comments',
    workspaceId,
    ...(automationId ? { automationId } : {}),
  })
}
