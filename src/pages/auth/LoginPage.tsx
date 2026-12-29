import * as React from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import {
  Activity,
  AlertCircle,
  ArrowUpRight,
  BarChart3,
  Github,
  Inbox,
  Loader2,
  MessageSquare,
  Send,
  Zap,
} from 'lucide-react'
import { signInWithGoogle } from '@/modules/auth/authService'
import { GITHUB_REPO_URL } from '@/lib/env'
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
    <div className="flex min-h-screen flex-col bg-[#0a0a0d] text-zinc-100">
      {/* Top Navbar */}
      <header className="border-b border-white/[0.07]">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between px-4 sm:px-6">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-full bg-white text-zinc-950">
              <Activity className="h-4 w-4" />
            </div>
            <span className="text-sm font-semibold tracking-tight text-white">
              SocialFlow
            </span>
          </div>

          <div className="flex items-center gap-4 text-xs text-zinc-400">
            <Link to="/privacy" className="transition-colors hover:text-white">
              Privacy
            </Link>
            <a
              href={GITHUB_REPO_URL}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.1] bg-[#141419] px-3 py-1.5 font-medium text-zinc-200 transition-colors hover:border-white/[0.2] hover:text-white"
            >
              <Github className="h-3.5 w-3.5" />
              GitHub
              <ArrowUpRight className="h-3 w-3 text-zinc-500" />
            </a>
          </div>
        </div>
      </header>

      {/* Hero + Sign-In */}
      <main className="mx-auto flex w-full max-w-6xl flex-1 items-center px-4 py-12 sm:px-6 lg:py-16">
        <div className="grid w-full items-center gap-10 lg:grid-cols-[1.2fr_0.8fr] lg:gap-12">
          {/* Left: Product Overview & Flow Preview */}
          <div className="space-y-8">
            <div className="space-y-4">
              <div className="inline-flex items-center gap-2 rounded-full border border-white/[0.09] bg-[#141419] px-3 py-1 text-xs text-zinc-300">
                <Zap className="h-3.5 w-3.5 text-violet-400" />
                <span>Open-source Instagram automation</span>
              </div>

              <h1 className="text-3xl font-bold tracking-tight text-white sm:text-5xl sm:leading-[1.1]">
                Turn Instagram comments into instant DMs.
              </h1>

              <p className="max-w-xl text-sm leading-relaxed text-zinc-400 sm:text-base">
                Automate comment-to-DM replies, link buttons, and inbox
                conversations for Instagram Business and Creator accounts.
              </p>
            </div>

            {/* Compact Product Flow Preview */}
            <div className="rounded-xl border border-white/[0.08] bg-[#111116] p-4 sm:p-5">
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="rounded-lg border border-white/[0.07] bg-[#16161d] p-3">
                  <div className="flex items-center gap-2 text-xs font-medium text-zinc-300">
                    <MessageSquare className="h-3.5 w-3.5 text-violet-400" />
                    1. Comment Trigger
                  </div>
                  <p className="mt-2 text-xs text-zinc-400">
                    Viewer comments{' '}
                    <span className="rounded bg-violet-500/15 px-1.5 py-0.5 font-mono text-[11px] text-violet-300">
                      GUIDE
                    </span>{' '}
                    on your reel or post.
                  </p>
                </div>

                <div className="rounded-lg border border-white/[0.07] bg-[#16161d] p-3">
                  <div className="flex items-center gap-2 text-xs font-medium text-zinc-300">
                    <Send className="h-3.5 w-3.5 text-violet-400" />
                    2. Instant Reply
                  </div>
                  <p className="mt-2 text-xs text-zinc-400">
                    Rotates a public reply and sends a DM with your link button.
                  </p>
                </div>

                <div className="rounded-lg border border-white/[0.07] bg-[#16161d] p-3">
                  <div className="flex items-center gap-2 text-xs font-medium text-zinc-300">
                    <BarChart3 className="h-3.5 w-3.5 text-violet-400" />
                    3. Track &amp; Reply
                  </div>
                  <p className="mt-2 text-xs text-zinc-400">
                    Logs contacts, link clicks, and 24h DM threads in one inbox.
                  </p>
                </div>
              </div>
            </div>

            {/* Key Capabilities */}
            <div className="grid gap-4 pt-1 sm:grid-cols-3">
              <div className="space-y-1">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-200">
                  <Zap className="h-3.5 w-3.5 text-zinc-400" />
                  Comment &amp; DM Rules
                </div>
                <p className="text-xs text-zinc-500">
                  Match keywords on specific reels, posts, or incoming DMs.
                </p>
              </div>

              <div className="space-y-1">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-200">
                  <Inbox className="h-3.5 w-3.5 text-zinc-400" />
                  Unified Inbox
                </div>
                <p className="text-xs text-zinc-500">
                  Reply manually to threads or manage captured leads and tags.
                </p>
              </div>

              <div className="space-y-1">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-200">
                  <Github className="h-3.5 w-3.5 text-zinc-400" />
                  Self-Hostable
                </div>
                <p className="text-xs text-zinc-500">
                  Use 100 free DMs here or run your own instance from GitHub.
                </p>
              </div>
            </div>
          </div>

          {/* Right: Sign-In Card */}
          <Card className="w-full border-white/[0.09] bg-[#141419] shadow-2xl">
            <CardHeader className="space-y-1.5">
              <div className="mb-1 flex items-center gap-2.5">
                <div className="flex h-8 w-8 items-center justify-center rounded-full bg-white text-zinc-950">
                  <Activity className="h-4 w-4" />
                </div>
                <span className="text-sm font-semibold tracking-tight text-white">
                  SocialFlow
                </span>
              </div>
              <CardTitle className="text-lg text-white">
                Sign in to SocialFlow
              </CardTitle>
              <CardDescription>
                Sign in with Google to connect your Instagram account and build
                automations.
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
                <span>
                  {submitting ? 'Redirecting to Google...' : 'Continue with Google'}
                </span>
              </Button>

              <p className="text-center text-[11px] text-zinc-500">
                Includes 100 free automated DMs ·{' '}
                <Link to="/privacy" className="underline hover:text-zinc-300">
                  Privacy Policy
                </Link>
              </p>
            </CardContent>
          </Card>
        </div>
      </main>

      {/* Footer */}
      <footer className="border-t border-white/[0.07]">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-4 py-4 text-xs text-zinc-500 sm:px-6">
          <span>SocialFlow</span>
          <div className="flex items-center gap-5">
            <Link to="/privacy" className="hover:text-zinc-300">
              Privacy
            </Link>
            <Link to="/data-deletion" className="hover:text-zinc-300">
              Data Deletion
            </Link>
            <a
              href={GITHUB_REPO_URL}
              target="_blank"
              rel="noreferrer"
              className="hover:text-zinc-300"
            >
              GitHub
            </a>
          </div>
        </div>
      </footer>
    </div>
  )
}
