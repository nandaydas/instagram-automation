import * as React from 'react'
import { useSearchParams } from 'react-router-dom'
import { Activity, AlertCircle, Loader2 } from 'lucide-react'
import { signInWithGoogle } from '@/modules/auth/authService'
import { safeErrorMessage } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { useToast } from '@/components/ui/toaster'

function GoogleIcon() {
  return (
    <svg className="h-4 w-4" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
      />
      <path
        fill="#FBBC05"
        d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
      />
    </svg>
  )
}

export function LoginPage() {
  const [params] = useSearchParams()
  const { toast } = useToast()
  const [submitting, setSubmitting] = React.useState(false)

  const oauthError = params.get('error_description') ?? params.get('error')

  const handleGoogleSignIn = async () => {
    setSubmitting(true)
    try {
      await signInWithGoogle()
    } catch (err) {
      toast({
        title: 'Google sign in failed',
        description: safeErrorMessage(err),
        variant: 'error',
      })
      setSubmitting(false)
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#0a0a0d] p-4">
      <Card className="w-full max-w-sm border-white/[0.09] bg-[#141419] shadow-2xl">
        <CardHeader className="space-y-1.5">
          <div className="mb-2 flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-full bg-white text-zinc-950">
              <Activity className="h-4 w-4" />
            </div>
            <span className="text-sm font-semibold tracking-tight text-white">
              SocialFlow
            </span>
          </div>
          <CardTitle className="text-lg text-white">Sign in to SocialFlow</CardTitle>
          <CardDescription>
            Use your Google account to access your workspaces, then connect one or
            more Instagram Professional accounts inside.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {oauthError ? (
            <div className="flex items-start gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-300">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{oauthError}</span>
            </div>
          ) : null}

          <Button
            type="button"
            className="w-full"
            onClick={handleGoogleSignIn}
            disabled={submitting}
          >
            {submitting ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <GoogleIcon />
            )}
            <span>{submitting ? 'Redirecting to Google...' : 'Continue with Google'}</span>
          </Button>

          <p className="text-center text-[11px] text-zinc-500">
            Multi-tenant workspaces are isolated by Supabase Auth &amp; Row Level
            Security.
          </p>
        </CardContent>
      </Card>
    </div>
  )
}
