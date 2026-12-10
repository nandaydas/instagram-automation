import { supabase } from '@/lib/supabase'
import { slugify } from '@/lib/utils'
import type {
  AuditLog,
  UserDmQuota,
  Workspace,
  WorkspaceMember,
  WorkspaceRole,
} from '@/types/domain'

export async function listWorkspaces(): Promise<Workspace[]> {
  const { data, error } = await supabase
    .from('workspaces')
    .select('*')
    .order('created_at', { ascending: true })

  if (error) throw error
  return (data ?? []) as Workspace[]
}

export async function createWorkspace(params: {
  name: string
  ownerId: string
  planTier?: Workspace['plan_tier']
}): Promise<Workspace> {
  const { data, error } = await supabase
    .from('workspaces')
    .insert({
      name: params.name.trim(),
      slug: slugify(params.name),
      owner_id: params.ownerId,
      plan_tier: params.planTier ?? 'free',
    })
    .select('*')
    .single()

  if (error) throw error
  return data as Workspace
}

export async function updateWorkspace(
  workspaceId: string,
  updates: Partial<Pick<Workspace, 'name' | 'settings'>>,
): Promise<Workspace> {
  const { data, error } = await supabase
    .from('workspaces')
    .update(updates)
    .eq('id', workspaceId)
    .select('*')
    .single()

  if (error) throw error
  return data as Workspace
}

export async function listWorkspaceMembers(
  workspaceId: string,
): Promise<WorkspaceMember[]> {
  const { data, error } = await supabase
    .from('workspace_members')
    .select(
      '*, profile:profiles(id, email, full_name, avatar_url)',
    )
    .eq('workspace_id', workspaceId)
    .order('joined_at', { ascending: true })

  if (error) throw error
  return (data ?? []) as WorkspaceMember[]
}

export async function inviteWorkspaceMember(params: {
  workspaceId: string
  email: string
  role: Exclude<WorkspaceRole, 'owner'>
}): Promise<{ ok: boolean; reason?: string }> {
  const { data, error } = await supabase.rpc('invite_workspace_member_by_email', {
    p_workspace_id: params.workspaceId,
    p_email: params.email.trim(),
    p_role: params.role,
  })
  if (error) throw error
  return (data ?? { ok: false }) as { ok: boolean; reason?: string }
}

export async function updateWorkspaceMemberRole(
  memberId: string,
  role: WorkspaceRole,
): Promise<void> {
  const { error } = await supabase
    .from('workspace_members')
    .update({ role })
    .eq('id', memberId)
  if (error) throw error
}

export async function removeWorkspaceMember(memberId: string): Promise<void> {
  const { error } = await supabase
    .from('workspace_members')
    .delete()
    .eq('id', memberId)
  if (error) throw error
}

export async function listAuditLogs(workspaceId: string): Promise<AuditLog[]> {
  const { data, error } = await supabase
    .from('audit_logs')
    .select('*')
    .eq('workspace_id', workspaceId)
    .order('created_at', { ascending: false })
    .limit(50)

  if (error) throw error
  return (data ?? []) as AuditLog[]
}

export async function fetchUserDmQuota(userId: string): Promise<UserDmQuota> {
  const { data, error } = await supabase
    .from('user_dm_quotas')
    .select('user_id, dms_sent, dm_limit, updated_at')
    .eq('user_id', userId)
    .maybeSingle()

  if (error) throw error
  if (!data) {
    return {
      user_id: userId,
      dms_sent: 0,
      dm_limit: 100,
      updated_at: new Date().toISOString(),
    }
  }
  return data as UserDmQuota
}
