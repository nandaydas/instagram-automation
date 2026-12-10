import type { getSupabaseAdmin } from './supabaseAdmin.ts'

type AdminClient = ReturnType<typeof getSupabaseAdmin>

export interface DmQuotaReservation {
  allowed: boolean
  userId?: string
  dmsSent: number
  dmLimit: number
  reason?: string
}

export async function reserveDmQuota(
  admin: AdminClient,
  workspaceId: string,
  fallbackUserId?: string | null,
): Promise<DmQuotaReservation> {
  const { data, error } = await admin.rpc('consume_user_dm_quota', {
    p_workspace_id: workspaceId,
    p_fallback_user_id: fallbackUserId ?? null,
  })

  if (error || !data || typeof data !== 'object') {
    throw new Error(error?.message ?? 'Failed to verify user DM quota')
  }

  const row = data as Record<string, unknown>
  return {
    allowed: Boolean(row.allowed),
    userId: row.user_id ? String(row.user_id) : undefined,
    dmsSent: Number(row.dms_sent ?? 0),
    dmLimit: Number(row.dm_limit ?? 100),
    reason: row.reason ? String(row.reason) : undefined,
  }
}

export async function refundDmQuota(
  admin: AdminClient,
  userId?: string | null,
): Promise<void> {
  if (!userId) return
  const { error } = await admin.rpc('refund_user_dm_quota', {
    p_user_id: userId,
  })
  if (error) {
    console.warn('Failed to refund DM quota:', error.message)
  }
}
