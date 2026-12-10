import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2.49.8'

export function getSupabaseAdmin(): SupabaseClient {
  const url = Deno.env.get('SUPABASE_URL')
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!url || !serviceKey) {
    throw new Error('Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY')
  }
  return createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
}

export async function requireAuthenticatedUser(req: Request): Promise<{
  userId: string
  email: string | null
}> {
  const authHeader = req.headers.get('Authorization')
  if (!authHeader?.startsWith('Bearer ')) {
    throw new Error('Missing authorization token')
  }
  const token = authHeader.slice('Bearer '.length).trim()
  const url = Deno.env.get('SUPABASE_URL')
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY')
  if (!url || !anonKey) {
    throw new Error('Missing SUPABASE_URL or SUPABASE_ANON_KEY')
  }

  const client = createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { data, error } = await client.auth.getUser(token)
  if (error || !data.user) {
    throw new Error('Invalid or expired session')
  }
  return { userId: data.user.id, email: data.user.email ?? null }
}

export async function requireWorkspaceRole(
  admin: SupabaseClient,
  workspaceId: string,
  userId: string,
  allowedRoles: string[],
): Promise<string> {
  const { data, error } = await admin
    .from('workspace_members')
    .select('role')
    .eq('workspace_id', workspaceId)
    .eq('user_id', userId)
    .maybeSingle()

  if (error || !data || !allowedRoles.includes(data.role)) {
    throw new Error('Forbidden: insufficient workspace permissions')
  }
  return data.role as string
}
