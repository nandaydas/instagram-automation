import * as React from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  CheckCircle2,
  ExternalLink,
  Instagram,
  RefreshCw,
  Trash2,
  Unplug,
} from 'lucide-react'
import { useWorkspace } from '@/app/providers/WorkspaceProvider'
import { formatRelativeTime, safeErrorMessage } from '@/lib/utils'
import {
  deleteInstagramAccount,
  disconnectInstagramAccount,
  listInstagramAccounts,
  refreshInstagramToken,
  startInstagramOAuth,
  syncInstagramAccount,
} from '@/modules/instagram/instagramService'
import type { InstagramAccount } from '@/types/domain'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { EmptyState } from '@/components/ui/empty-state'
import { useToast } from '@/components/ui/toaster'

export function InstagramAccountsPage() {
  const { activeWorkspace, canAdmin, refreshWorkspaces } = useWorkspace()
  const qc = useQueryClient()
  const { toast } = useToast()
  const [busyId, setBusyId] = React.useState<string | null>(null)
  const [connecting, setConnecting] = React.useState(false)
  const [accountToDelete, setAccountToDelete] =
    React.useState<InstagramAccount | null>(null)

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
      const authorizeUrl = await startInstagramOAuth(
        activeWorkspace.id,
        '/accounts',
      )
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

  const handleConfirmDelete = async () => {
    if (!activeWorkspace || !accountToDelete) return
    const target = accountToDelete
    setBusyId(target.id)
    try {
      await deleteInstagramAccount(activeWorkspace.id, target.id)
      setAccountToDelete(null)
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['instagram-accounts'] }),
        qc.invalidateQueries({ queryKey: ['automations'] }),
        qc.invalidateQueries({ queryKey: ['analytics'] }),
        qc.invalidateQueries({ queryKey: ['conversations'] }),
        qc.invalidateQueries({ queryKey: ['contacts'] }),
        refreshWorkspaces(),
      ])
      toast({ title: `Deleted @${target.username}`, variant: 'success' })
    } catch (err) {
      toast({
        title: 'Delete failed',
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
            Connect and manage your Instagram Business or Creator accounts.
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

      {accounts.length === 0 ? (
        <EmptyState
          icon={Instagram}
          title="No Instagram accounts connected"
          description="Connect an Instagram Professional account to start automating comments and DMs."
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
                        disabled={isBusy || acc.status === 'disconnected'}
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
                      ) : (
                        <Button
                          size="sm"
                          variant="outline"
                          className="border-destructive/40 text-destructive hover:bg-destructive/10 hover:text-destructive"
                          disabled={isBusy}
                          onClick={() => setAccountToDelete(acc)}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          Delete
                        </Button>
                      )}
                    </div>
                  ) : null}
                </CardContent>
              </Card>
            )
          })}
        </div>
      )}

      <Dialog
        open={Boolean(accountToDelete)}
        onOpenChange={(open) => {
          if (!open && busyId !== accountToDelete?.id) {
            setAccountToDelete(null)
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              Delete @{accountToDelete?.username}?
            </DialogTitle>
            <DialogDescription>
              This permanently removes this Instagram account along with its
              automations, contacts, and conversation history from this
              workspace. If this workspace has no other accounts, it will also
              be cleaned up.
            </DialogDescription>
          </DialogHeader>
          <div className="flex justify-end gap-2 pt-2">
            <Button
              size="sm"
              variant="outline"
              disabled={Boolean(busyId)}
              onClick={() => setAccountToDelete(null)}
            >
              Cancel
            </Button>
            <Button
              size="sm"
              variant="destructive"
              disabled={Boolean(busyId)}
              onClick={handleConfirmDelete}
            >
              <Trash2 className="h-3.5 w-3.5" />
              {busyId ? 'Deleting...' : 'Delete Permanently'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}
