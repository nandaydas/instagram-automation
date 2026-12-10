import { z } from 'zod'

const publicEnvSchema = z.object({
  VITE_SUPABASE_URL: z.string().url().optional().or(z.literal('')),
  VITE_SUPABASE_PUBLISHABLE_KEY: z.string().optional().or(z.literal('')),
  VITE_SUPABASE_ANON_KEY: z.string().optional().or(z.literal('')),
  VITE_APP_URL: z.string().url().optional().or(z.literal('')),
})

const parsed = publicEnvSchema.safeParse({
  VITE_SUPABASE_URL: import.meta.env.VITE_SUPABASE_URL,
  VITE_SUPABASE_PUBLISHABLE_KEY: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
  VITE_SUPABASE_ANON_KEY: import.meta.env.VITE_SUPABASE_ANON_KEY,
  VITE_APP_URL: import.meta.env.VITE_APP_URL,
})

const raw = parsed.success
  ? parsed.data
  : {
      VITE_SUPABASE_URL: '',
      VITE_SUPABASE_PUBLISHABLE_KEY: '',
      VITE_SUPABASE_ANON_KEY: '',
      VITE_APP_URL: '',
    }

const supabaseKey =
  (raw.VITE_SUPABASE_PUBLISHABLE_KEY && raw.VITE_SUPABASE_PUBLISHABLE_KEY.length > 0
    ? raw.VITE_SUPABASE_PUBLISHABLE_KEY
    : raw.VITE_SUPABASE_ANON_KEY) ?? ''

export const GITHUB_REPO_URL =
  'https://github.com/nandaydas/instagram-automation'

export const env = {
  supabaseUrl: raw.VITE_SUPABASE_URL ?? '',
  supabaseAnonKey: supabaseKey,
  appUrl:
    typeof window !== 'undefined' && window.location.origin
      ? window.location.origin
      : raw.VITE_APP_URL && raw.VITE_APP_URL.length > 0
        ? raw.VITE_APP_URL
        : 'http://localhost:5173',
  isSupabaseConfigured:
    Boolean(raw.VITE_SUPABASE_URL) &&
    Boolean(supabaseKey) &&
    !(raw.VITE_SUPABASE_URL ?? '').includes('your-project-ref'),
} as const
