import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { env } from './env'

const fallbackUrl = 'https://placeholder.supabase.co'
const fallbackAnonKey = 'placeholder-anon-key'

export const supabase: SupabaseClient = createClient(
  env.isSupabaseConfigured ? env.supabaseUrl : fallbackUrl,
  env.isSupabaseConfigured ? env.supabaseAnonKey : fallbackAnonKey,
  {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
    },
  },
)

export function getEdgeFunctionUrl(functionName: string): string {
  const base = env.supabaseUrl.replace(/\/+$/, '')
  return `${base}/functions/v1/${functionName}`
}
