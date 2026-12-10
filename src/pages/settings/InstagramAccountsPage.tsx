import * as React from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  CheckCircle2,
  ExternalLink,
  Instagram,
  RefreshCw,
  ShieldCheck,
  Unplug,
} from 'lucide-react'
import { useWorkspace } from '@/app/providers/WorkspaceProvider'
import { formatRelativeTime, safeErrorMessage } from '@/lib/utils'
import {
  disconnectInstagramAccount,
  listInstagramAccounts,
  refreshInstagramToken,
  startInstagramOAuth,
  syncInstagramAccount,
} from '@/modules/instagram/instagramService'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { EmptyState } from '@/components/ui/empty-state'
import { useToast } from '@/components/ui/toaster'

export function InstagramAccountsPage() {
  const { activeWorkspace, canAdmin } = useWorkspace()
  const qc = useQueryClient()
  const { toast } = useToast()
  const [busyId, setBusyId] = React.useState<string | null>(null)
  const [connecting, setConnecting] = React.useState(false)

  const accountsQuery = useQuery({
    queryKey: ['instagram-accounts', activeWorkspace?.id],
    queryFn: () => listInstagramAccounts(activeWorkspace!.id),
    enabled: Boolean(activeWorkspace?.id),
  })

  const accounts = accountsQuery.data ?? []

  const handleConnect = async () => {
    if (!activeWorkspace) return
    setConnecting(true)
    try {
      const authorizeUrl = await startInstagramOAuth(activeWorkspace.id)
      window.location.href = authorizeUrl
    } catch (err) {
      toast({
        title: 'Instagram OAuth not ready',
        description: safeErrorMessage(err),
        variant: 'error',
      })
      setConnecting(false)
    }
  }

  const handleAction = async (
    accountId: string,
    fn: () => Promise<unknown>,
    successTitle: string,
  ) => {
    setBusyId(accountId)
    try {
      await fn()
      await qc.invalidateQueries({ queryKey: ['instagram-accounts'] })
      toast({ title: successTitle, variant: 'success' })
    } catch (err) {
      toast({
        title: 'Action failed',
        description: safeErrorMessage(err),
        variant: 'error',
      })
    } finally {
      setBusyId(null)
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">
            Instagram Accounts
          </h1>
          <p className="text-xs text-muted-foreground">
            Connect Business or Creator accounts via the official Meta Instagram
            Login API.
          </p>
        </div>
        {canAdmin ? (
          <Button size="sm" onClick={handleConnect} disabled={connecting}>
            <Instagram className="h-3.5 w-3.5" />
            {connecting ? 'Redirecting to Meta...' : 'Connect Instagram Account'}
            <ExternalLink className="h-3 w-3" />
          </Button>
        ) : null}
      </div>

      {/* Official API Notice */}
      <Card>
        <CardHeader className="pb-3">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-emerald-600" />
            <CardTitle>Official Meta Unified &amp; Instagram Login Integration</CardTitle>
          </div>
          <CardDescription>
            Authorized scopes:{' '}
            <code className="font-mono">instagram_basic</code>,{' '}
            <code className="font-mono">instagram_manage_comments</code>,{' '}
            <code className="font-mono">instagram_manage_messages</code>.
            Tokens are encrypted server-side with AES-256-GCM and never exposed to
            the browser.
          </CardDescription>
        </CardHeader>
      </Card>

      {accounts.length === 0 ? (
        <EmptyState
          icon={Instagram}
          title="No Instagram accounts connected"
          description="Connect an Instagram Professional account using official Meta OAuth to start automating comments and DMs."
          action={
            canAdmin ? (
              <Button size="sm" onClick={handleConnect} disabled={connecting}>
                Connect Instagram Account
              </Button>
            ) : null
          }
        />
      ) : (
        <div className="grid gap-3">
          {accounts.map((acc) => {
            const isBusy = busyId === acc.id
            const daysRemaining = acc.token_expires_at
              ? Math.max(
                  0,
                  Math.ceil(
                    (new Date(acc.token_expires_at).getTime() - Date.now()) /
                      (1000 * 60 * 60 * 24),
                  ),
                )
              : null

            return (
              <Card key={acc.id}>
                <CardContent className="flex flex-wrap items-center justify-between gap-4 p-4">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold">
                        @{acc.username}
                      </span>
                      <Badge
                        variant={
                          acc.status === 'connected'
                            ? 'success'
                            : acc.status === 'expiring'
                              ? 'warning'
                              : 'destructive'
                        }
                      >
                        {acc.status}
                      </Badge>
                      {acc.webhook_subscribed ? (
                        <Badge variant="secondary" className="gap-1">
                          <CheckCircle2 className="h-3 w-3 text-emerald-600" />
                          Webhooks Active
                        </Badge>
                      ) : null}
                    </div>
                    <p className="text-xs text-muted-foreground">
                      IG User ID: <span className="font-mono">{acc.ig_user_id}</span>{' '}
                      · Followers: {acc.followers_count.toLocaleString()} · Token
                      expiry:{' '}
                      {daysRemaining !== null ? `${daysRemaining}d remaining` : '—'}{' '}
                      · Synced {formatRelativeTime(acc.last_synced_at)}
                    </p>
                  </div>

                  {canAdmin && activeWorkspace ? (
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={isBusy}
                        onClick={() =>
                          handleAction(
                            acc.id,
                            () =>
                              syncInstagramAccount(activeWorkspace.id, acc.id),
                            'Account profile synced',
                          )
                        }
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                        Sync
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={isBusy || acc.status === 'disconnected'}
                        onClick={() =>
                          handleAction(
                            acc.id,
                            () =>
                              refreshInstagramToken(activeWorkspace.id, acc.id),
                            'Long-lived token refreshed (60 days)',
                          )
                        }
                      >
                        Refresh Token
                      </Button>
                      {acc.status !== 'disconnected' ? (
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={isBusy}
                          onClick={() =>
                            handleAction(
                              acc.id,
                              () =>
                                disconnectInstagramAccount(
                                  activeWorkspace.id,
                                  acc.id,
                                ),
                              'Account disconnected',
                            )
                          }
                        >
                          <Unplug className="h-3.5 w-3.5 text-destructive" />
                          Disconnect
                        </Button>
                      ) : null}
                    </div>
                  ) : null}
                </CardContent>
              </Card>
            )
          })}
        </div>
      )}
    </div>
  )
}
