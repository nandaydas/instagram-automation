import * as React from 'react'
import { Link } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Copy,
  GitBranch,
  History,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
  Zap,
} from 'lucide-react'
import { useAuth } from '@/app/providers/AuthProvider'
import { useWorkspace } from '@/app/providers/WorkspaceProvider'
import { formatRelativeTime, safeErrorMessage } from '@/lib/utils'
import {
  deleteAutomation,
  duplicateAutomation,
  listAutomationExecutions,
  listAutomations,
  updateAutomation,
} from '@/modules/automations/automationService'
import {
  listInstagramAccounts,
  syncRecentComments,
  type CommentSyncResult,
} from '@/modules/instagram/instagramService'
import type { Automation } from '@/types/domain'
import { SimpleAutomationDialog } from '@/components/automations/SimpleAutomationDialog'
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useToast } from '@/components/ui/toaster'

export function AutomationsPage() {
  const { user } = useAuth()
  const { activeWorkspace, canEdit } = useWorkspace()
  const qc = useQueryClient()
  const { toast } = useToast()

  const [statusFilter, setStatusFilter] = React.useState('all')
  const [execFilter, setExecFilter] = React.useState('all')
  const [dialogOpen, setDialogOpen] = React.useState(false)
  const [editing, setEditing] = React.useState<Automation | null>(null)
  const [syncingAutomationId, setSyncingAutomationId] = React.useState<string | null>(null)
  const [lastSync, setLastSync] = React.useState<
    (CommentSyncResult & { automationName: string }) | null
  >(null)

  const accountsQuery = useQuery({
    queryKey: ['instagram-accounts', activeWorkspace?.id],
    queryFn: () => listInstagramAccounts(activeWorkspace!.id),
    enabled: Boolean(activeWorkspace?.id),
  })

  const automationsQuery = useQuery({
    queryKey: ['automations', activeWorkspace?.id],
    queryFn: () => listAutomations(activeWorkspace!.id),
    enabled: Boolean(activeWorkspace?.id),
  })

  const executionsQuery = useQuery({
    queryKey: ['executions', activeWorkspace?.id, execFilter],
    queryFn: () =>
      listAutomationExecutions({
        workspaceId: activeWorkspace!.id,
        status: execFilter,
        limit: 100,
      }),
    enabled: Boolean(activeWorkspace?.id),
  })

  const accounts = accountsQuery.data ?? []
  const automations = (automationsQuery.data ?? []).filter((a) =>
    statusFilter === 'all' ? true : a.status === statusFilter,
  )
  const executions = executionsQuery.data ?? []

  const refresh = async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ['automations'] }),
      qc.invalidateQueries({ queryKey: ['executions'] }),
      qc.invalidateQueries({ queryKey: ['analytics'] }),
    ])
  }

  const handleToggle = async (automation: Automation) => {
    try {
      const next = automation.status === 'active' ? 'paused' : 'active'
      await updateAutomation(automation.id, { status: next })
      await refresh()
      toast({
        title: `Automation ${next === 'active' ? 'activated' : 'paused'}`,
      })
    } catch (err) {
      toast({
        title: 'Status update failed',
        description: safeErrorMessage(err),
        variant: 'error',
      })
    }
  }

  const handleDuplicate = async (automation: Automation) => {
    try {
      await duplicateAutomation(automation, user?.id)
      await refresh()
      toast({ title: 'Automation duplicated', variant: 'success' })
    } catch (err) {
      toast({
        title: 'Duplicate failed',
        description: safeErrorMessage(err),
        variant: 'error',
      })
    }
  }

  const handleDelete = async (automation: Automation) => {
    try {
      await deleteAutomation(automation.id)
      await refresh()
      toast({ title: 'Automation deleted' })
    } catch (err) {
      toast({
        title: 'Delete failed',
        description: safeErrorMessage(err),
        variant: 'error',
      })
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Automations</h1>
          <p className="text-xs text-muted-foreground">
            Create Comment-to-DM rules, DM keyword responders, and story triggers.
          </p>
        </div>
        {canEdit ? (
          <Button
            size="sm"
            disabled={accounts.length === 0}
            onClick={() => {
              setEditing(null)
              setDialogOpen(true)
            }}
          >
            <Plus className="h-3.5 w-3.5" />
            New Automation
          </Button>
        ) : null}
      </div>

      {lastSync ? (
        <Card>
          <CardContent className="space-y-2 p-4 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold">
                Comment Sync ({lastSync.automationName}): {lastSync.scannedMedia}{' '}
                post(s) scanned · {lastSync.totalCommentsSeen} comments fetched ·{' '}
                {lastSync.queued} queued · {lastSync.executed} triggered
              </span>
              <span className="text-muted-foreground">
                Skipped: {lastSync.skippedSelf} self · {lastSync.skippedReplies}{' '}
                replies · {lastSync.skippedDuplicate} duplicate
              </span>
            </div>
            {lastSync.mediaDebug && lastSync.mediaDebug.length > 0 ? (
              <div className="space-y-1 border-t pt-2 text-[11px] text-muted-foreground">
                {lastSync.mediaDebug.map((m) => (
                  <div key={m.id}>
                    <span className="font-mono">{m.id}</span> ({m.productType}) —
                    IG count: {m.reportedCommentsCount}, API fetched:{' '}
                    {m.fetchedComments}
                    {m.caption ? ` · "${m.caption}"` : ''}
                    {m.sampleTexts.length > 0
                      ? ` · [${m.sampleTexts.join(' | ')}]`
                      : ''}
                  </div>
                ))}
              </div>
            ) : null}
          </CardContent>
        </Card>
      ) : null}

      <Tabs defaultValue="rules">
        <TabsList>
          <TabsTrigger value="rules">Automations ({automations.length})</TabsTrigger>
          <TabsTrigger value="executions">
            <History className="mr-1.5 h-3.5 w-3.5" />
            Execution History ({executions.length})
          </TabsTrigger>
        </TabsList>

        <TabsContent value="rules" className="space-y-4">
          <div className="flex items-center justify-between gap-3">
            <Select value={statusFilter} onValueChange={setStatusFilter}>
              <SelectTrigger className="w-44">
                <SelectValue placeholder="Filter status" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All statuses</SelectItem>
                <SelectItem value="active">Active</SelectItem>
                <SelectItem value="paused">Paused</SelectItem>
                <SelectItem value="draft">Draft</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {automations.length === 0 ? (
            <EmptyState
              icon={Zap}
              title={
                accounts.length === 0
                  ? 'Connect an Instagram account first'
                  : 'No automations yet'
              }
              description={
                accounts.length === 0
                  ? 'You need at least one connected Instagram Professional account before creating an automation.'
                  : 'Build your first Comment-to-DM automation to send instant private replies when users comment a keyword.'
              }
              action={
                accounts.length === 0 ? (
                  <Button size="sm" variant="outline" asChild>
                    <Link to="/accounts">Go to Instagram Accounts</Link>
                  </Button>
                ) : canEdit ? (
                  <Button
                    size="sm"
                    onClick={() => {
                      setEditing(null)
                      setDialogOpen(true)
                    }}
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Create Automation
                  </Button>
                ) : null
              }
            />
          ) : (
            <div className="grid gap-3">
              {automations.map((auto) => (
                <Card key={auto.id}>
                  <CardContent className="flex flex-wrap items-center justify-between gap-4 p-4">
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold">{auto.name}</span>
                        <Badge
                          variant={
                            auto.status === 'active'
                              ? 'success'
                              : auto.status === 'paused'
                                ? 'warning'
                                : 'secondary'
                          }
                        >
                          {auto.status}
                        </Badge>
                      </div>

                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                        <span>
                          Account: @{auto.instagram_account?.username ?? 'unknown'}
                        </span>
                        <span>·</span>
                        <span>Trigger: {auto.trigger_type}</span>
                        <span>·</span>
                        <span>
                          Keywords:{' '}
                          {(auto.simple_config.keywords ?? []).length > 0
                            ? auto.simple_config.keywords.join(', ')
                            : 'Any'}
                        </span>
                        <span>·</span>
                        <span>
                          Runs: {auto.stats_executions} ({auto.stats_success} ok /{' '}
                          {auto.stats_failures} failed)
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      {canEdit && auto.trigger_type.includes('comment') ? (
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={syncingAutomationId === auto.id}
                          onClick={async () => {
                            if (!activeWorkspace) return
                            setSyncingAutomationId(auto.id)
                            try {
                              const res = await syncRecentComments(
                                activeWorkspace.id,
                                auto.id,
                              )
                              setLastSync({ ...res, automationName: auto.name })
                              await refresh()
                              toast({
                                title: `Synced "${auto.name}"`,
                                description: `${res.scannedMedia} post(s) scanned, ${res.totalCommentsSeen} comment(s) fetched, ${res.executed} triggered.`,
                                variant: res.executed > 0 ? 'success' : 'default',
                              })
                            } catch (err) {
                              toast({
                                title: 'Comment sync failed',
                                description: safeErrorMessage(err),
                                variant: 'error',
                              })
                            } finally {
                              setSyncingAutomationId(null)
                            }
                          }}
                          title={
                            auto.simple_config.targetMediaId
                              ? 'Sync comments for this specific post/reel'
                              : 'Sync recent comments for this automation'
                          }
                        >
                          <RefreshCw
                            className={`h-3.5 w-3.5 ${
                              syncingAutomationId === auto.id ? 'animate-spin' : ''
                            }`}
                          />
                          Sync
                        </Button>
                      ) : null}
                      {canEdit ? (
                        <Switch
                          checked={auto.status === 'active'}
                          onCheckedChange={() => handleToggle(auto)}
                          title="Toggle active status"
                        />
                      ) : null}
                      <Button variant="outline" size="sm" asChild>
                        <Link to={`/builder/${auto.id}`}>
                          <GitBranch className="h-3.5 w-3.5" />
                          Flow
                        </Link>
                      </Button>
                      {canEdit ? (
                        <>
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => {
                              setEditing(auto)
                              setDialogOpen(true)
                            }}
                            title="Edit"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => handleDuplicate(auto)}
                            title="Duplicate"
                          >
                            <Copy className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => handleDelete(auto)}
                            title="Delete"
                          >
                            <Trash2 className="h-3.5 w-3.5 text-destructive" />
                          </Button>
                        </>
                      ) : null}
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </TabsContent>

        <TabsContent value="executions" className="space-y-4">
          <div className="flex items-center gap-3">
            <Select value={execFilter} onValueChange={setExecFilter}>
              <SelectTrigger className="w-44">
                <SelectValue placeholder="Filter status" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All runs</SelectItem>
                <SelectItem value="succeeded">Succeeded</SelectItem>
                <SelectItem value="failed">Failed</SelectItem>
                <SelectItem value="skipped">Skipped</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <Card>
            <CardHeader>
              <CardTitle>Execution Log</CardTitle>
              <CardDescription>
                Every webhook evaluation, private reply, DM, and failure reason.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {executions.length === 0 ? (
                <p className="py-8 text-center text-xs text-muted-foreground">
                  No execution logs match the selected filter.
                </p>
              ) : (
                <div className="divide-y">
                  {executions.map((exec) => (
                    <div
                      key={exec.id}
                      className="flex flex-wrap items-start justify-between gap-3 py-3 text-xs"
                    >
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <span className="font-medium">
                            {exec.automation?.name ?? 'Automation'}
                          </span>
                          <Badge
                            variant={
                              exec.status === 'succeeded'
                                ? 'success'
                                : exec.status === 'failed'
                                  ? 'destructive'
                                  : 'secondary'
                            }
                          >
                            {exec.status}
                          </Badge>
                        </div>
                        <p className="text-muted-foreground">
                          Contact:{' '}
                          {exec.contact?.username
                            ? `@${exec.contact.username}`
                            : 'Unknown'}{' '}
                          · Trigger: {exec.trigger_type}
                          {exec.duration_ms != null ? ` · ${exec.duration_ms}ms` : ''}
                        </p>
                        {exec.error_message ? (
                          <p className="text-destructive">
                            [{exec.error_code ?? 'ERROR'}] {exec.error_message}
                          </p>
                        ) : null}
                      </div>
                      <span className="text-muted-foreground">
                        {formatRelativeTime(exec.created_at)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      {activeWorkspace ? (
        <SimpleAutomationDialog
          open={dialogOpen}
          onOpenChange={setDialogOpen}
          workspaceId={activeWorkspace.id}
          userId={user?.id}
          accounts={accounts}
          editing={editing}
          onSaved={refresh}
        />
      ) : null}
    </div>
  )
}
