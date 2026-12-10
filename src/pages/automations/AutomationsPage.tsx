import * as React from 'react'
import { Link } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Copy,
  Film,
  GitBranch,
  History,
  Image as ImageIcon,
  Instagram,
  MessageSquare,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Zap,
} from 'lucide-react'
import { useAuth } from '@/app/providers/AuthProvider'
import { useWorkspace } from '@/app/providers/WorkspaceProvider'
import { GITHUB_REPO_URL } from '@/lib/env'
import { formatRelativeTime, safeErrorMessage } from '@/lib/utils'
import { fetchUserDmQuota } from '@/modules/workspaces/workspaceService'
import {
  deleteAutomation,
  duplicateAutomation,
  listAutomationExecutions,
  listAutomations,
  updateAutomation,
} from '@/modules/automations/automationService'
import {
  fetchAccountMedia,
  listInstagramAccounts,
  syncRecentComments,
  type CommentSyncResult,
  type InstagramMediaItem,
} from '@/modules/instagram/instagramService'
import type { Automation, TriggerType } from '@/types/domain'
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
import { Input } from '@/components/ui/input'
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

function formatTriggerSummary(triggerType: TriggerType, hasKeywords: boolean): string {
  switch (triggerType) {
    case 'reel_comment':
      return hasKeywords
        ? 'User comments on a reel and comment contains'
        : 'User comments on a reel'
    case 'post_comment':
      return hasKeywords
        ? 'User comments on a post or reel and comment contains'
        : 'User comments on a post or reel'
    case 'dm_keyword':
      return hasKeywords
        ? 'User sends a DM and message contains'
        : 'User sends a DM'
    case 'dm_received':
      return 'Any incoming Instagram DM'
    case 'story_reply':
      return 'User replies to your story'
    case 'story_mention':
      return 'User mentions you in a story'
    default:
      return triggerType
  }
}

export function AutomationsPage() {
  const { user } = useAuth()
  const { activeWorkspace, canEdit } = useWorkspace()
  const qc = useQueryClient()
  const { toast } = useToast()

  const [searchQuery, setSearchQuery] = React.useState('')
  const [triggerFilter, setTriggerFilter] = React.useState('all')
  const [statusFilter, setStatusFilter] = React.useState('all')
  const [execFilter, setExecFilter] = React.useState('all')
  const [dialogOpen, setDialogOpen] = React.useState(false)
  const [editing, setEditing] = React.useState<Automation | null>(null)
  const [syncingAutomationId, setSyncingAutomationId] = React.useState<string | null>(
    null,
  )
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

  const quotaQuery = useQuery({
    queryKey: ['user-dm-quota', user?.id],
    queryFn: () => fetchUserDmQuota(user!.id),
    enabled: Boolean(user?.id),
  })
  const quota = quotaQuery.data
  const quotaReached = Boolean(quota && quota.dms_sent >= quota.dm_limit)

  const accounts = accountsQuery.data ?? []
  const primaryAccountId = accounts[0]?.id

  const mediaQuery = useQuery({
    queryKey: ['instagram-media', activeWorkspace?.id, primaryAccountId],
    queryFn: () => fetchAccountMedia(activeWorkspace!.id, primaryAccountId!),
    enabled: Boolean(activeWorkspace?.id && primaryAccountId),
    staleTime: 60_000,
  })

  const mediaById = React.useMemo(() => {
    const map = new Map<string, InstagramMediaItem>()
    for (const item of mediaQuery.data ?? []) {
      map.set(item.id, item)
    }
    return map
  }, [mediaQuery.data])

  const allAutomations = automationsQuery.data ?? []
  const automations = React.useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    return allAutomations.filter((a) => {
      if (statusFilter !== 'all' && a.status !== statusFilter) return false
      if (triggerFilter !== 'all' && a.trigger_type !== triggerFilter) return false
      if (!q) return true
      const haystack = [
        a.name,
        a.description,
        a.simple_config.privateReplyText,
        ...(a.simple_config.keywords ?? []),
      ]
        .join(' ')
        .toLowerCase()
      return haystack.includes(q)
    })
  }, [allAutomations, searchQuery, statusFilter, triggerFilter])

  const executions = executionsQuery.data ?? []

  const refresh = async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ['automations'] }),
      qc.invalidateQueries({ queryKey: ['executions'] }),
      qc.invalidateQueries({ queryKey: ['analytics'] }),
      qc.invalidateQueries({ queryKey: ['user-dm-quota'] }),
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
      {quotaReached && quota ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-500/30 bg-[#18131a] px-4 py-2.5 text-xs">
          <div className="flex items-center gap-2 text-zinc-200">
            <span className="h-2 w-2 rounded-full bg-rose-500" />
            <span>
              <strong>
                {quota.dms_sent}/{quota.dm_limit} DMs used
              </strong>{' '}
              — your per-user DM hard limit was reached. Automated replies are paused.
            </span>
          </div>
          <a
            href={GITHUB_REPO_URL}
            target="_blank"
            rel="noreferrer"
            className="rounded-full bg-white px-3 py-1 text-[11px] font-semibold text-zinc-950 transition-colors hover:bg-zinc-200"
          >
            Self-host from GitHub
          </a>
        </div>
      ) : null}

      {/* Page Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/[0.07] pb-5">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white">
            Automations
          </h1>
          <p className="mt-1 text-xs text-zinc-400">
            Automate Comment-to-DM button cards, DM keywords, and story triggers.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <Button variant="outline" size="sm" asChild>
            <Link to="/builder">
              <GitBranch className="h-3.5 w-3.5" />
              Workflow Builder
            </Link>
          </Button>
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
              New automation
            </Button>
          ) : null}
        </div>
      </div>

      {lastSync ? (
        <Card className="border-violet-500/25 bg-[#15151d]">
          <CardContent className="space-y-2 p-4 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold text-white">
                Comment Sync ({lastSync.automationName}): {lastSync.scannedMedia}{' '}
                post(s) scanned · {lastSync.totalCommentsSeen} comments fetched ·{' '}
                {lastSync.queued} queued · {lastSync.executed} triggered
              </span>
              <span className="text-zinc-400">
                Skipped: {lastSync.skippedSelf} self · {lastSync.skippedReplies}{' '}
                replies · {lastSync.skippedDuplicate} duplicate
              </span>
            </div>
            {lastSync.mediaDebug && lastSync.mediaDebug.length > 0 ? (
              <div className="space-y-1 border-t border-white/[0.07] pt-2 text-[11px] text-zinc-400">
                {lastSync.mediaDebug.map((m) => (
                  <div key={m.id}>
                    <span className="font-mono text-zinc-300">{m.id}</span> (
                    {m.productType}) — IG count: {m.reportedCommentsCount}, API
                    fetched: {m.fetchedComments}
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

      <Tabs defaultValue="rules" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-base font-semibold tracking-tight text-white">
            My Automations
          </h2>
          <TabsList>
            <TabsTrigger value="rules">
              Rules ({allAutomations.length})
            </TabsTrigger>
            <TabsTrigger value="executions">
              <History className="mr-1.5 h-3.5 w-3.5" />
              Execution History ({executions.length})
            </TabsTrigger>
          </TabsList>
        </div>

        <TabsContent value="rules" className="space-y-4">
          {/* Search & Filters Row */}
          <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-zinc-500" />
              <Input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search all automations"
                className="pl-9"
              />
            </div>

            <div className="flex items-center gap-2">
              <Select value={triggerFilter} onValueChange={setTriggerFilter}>
                <SelectTrigger className="w-[150px]">
                  <SelectValue placeholder="Any trigger" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Any trigger</SelectItem>
                  <SelectItem value="reel_comment">Reel Comments</SelectItem>
                  <SelectItem value="post_comment">Post Comments</SelectItem>
                  <SelectItem value="dm_keyword">DM Keywords</SelectItem>
                  <SelectItem value="dm_received">Any Incoming DM</SelectItem>
                  <SelectItem value="story_reply">Story Replies</SelectItem>
                  <SelectItem value="story_mention">Story Mentions</SelectItem>
                </SelectContent>
              </Select>

              <Select value={statusFilter} onValueChange={setStatusFilter}>
                <SelectTrigger className="w-[135px]">
                  <SelectValue placeholder="Any status" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Any status</SelectItem>
                  <SelectItem value="active">Live</SelectItem>
                  <SelectItem value="paused">Paused</SelectItem>
                  <SelectItem value="draft">Draft</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          {automations.length === 0 ? (
            <EmptyState
              icon={Zap}
              title={
                accounts.length === 0
                  ? 'Connect an Instagram account first'
                  : allAutomations.length === 0
                    ? 'No automations yet'
                    : 'No automations match your filters'
              }
              description={
                accounts.length === 0
                  ? 'Connect an Instagram Professional account before creating an automation.'
                  : allAutomations.length === 0
                    ? 'Build your first Comment-to-DM automation to send instant private replies with link buttons.'
                    : 'Try clearing your search or status filter.'
              }
              action={
                accounts.length === 0 ? (
                  <Button size="sm" variant="outline" asChild>
                    <Link to="/accounts">Go to Instagram Accounts</Link>
                  </Button>
                ) : allAutomations.length === 0 && canEdit ? (
                  <Button
                    size="sm"
                    onClick={() => {
                      setEditing(null)
                      setDialogOpen(true)
                    }}
                  >
                    <Plus className="h-3.5 w-3.5" />
                    New automation
                  </Button>
                ) : null
              }
            />
          ) : (
            <div className="overflow-hidden rounded-xl border border-white/[0.08] bg-[#141419]">
              {/* Table Header */}
              <div className="hidden grid-cols-[minmax(0,1fr)_80px_88px_100px_252px] items-center gap-4 border-b border-white/[0.07] bg-white/[0.02] px-5 py-2.5 text-[11px] font-medium uppercase tracking-wider text-zinc-500 lg:grid">
                <span>Name</span>
                <span>Runs</span>
                <span>Success</span>
                <span>Modified</span>
                <span className="text-right">Actions</span>
              </div>

              {/* Rows */}
              <div className="divide-y divide-white/[0.06]">
                {automations.map((auto) => {
                  const keywords = auto.simple_config.keywords ?? []
                  const visibleKeywords = keywords.slice(0, 3)
                  const extraKeywords = Math.max(0, keywords.length - 3)
                  const mediaItem = auto.simple_config.targetMediaId
                    ? mediaById.get(auto.simple_config.targetMediaId)
                    : undefined
                  const thumbUrl = mediaItem?.thumbnail_url ?? mediaItem?.media_url
                  const successRate =
                    auto.stats_executions > 0
                      ? `${Math.round(
                          (auto.stats_success / auto.stats_executions) * 100,
                        )}%`
                      : '—'

                  return (
                    <div
                      key={auto.id}
                      className="grid grid-cols-1 items-center gap-4 px-5 py-3.5 transition-colors hover:bg-white/[0.02] lg:grid-cols-[minmax(0,1fr)_80px_88px_100px_252px]"
                    >
                      {/* Name & Trigger Summary */}
                      <div className="flex min-w-0 items-center gap-3.5">
                        <div className="flex h-14 w-11 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-white/[0.09] bg-[#1a1a22]">
                          {thumbUrl ? (
                            <img
                              src={thumbUrl}
                              alt=""
                              className="h-full w-full object-cover"
                            />
                          ) : auto.trigger_type === 'reel_comment' ? (
                            <Film className="h-4 w-4 text-zinc-400" />
                          ) : auto.trigger_type === 'post_comment' ? (
                            <ImageIcon className="h-4 w-4 text-zinc-400" />
                          ) : (
                            <MessageSquare className="h-4 w-4 text-zinc-400" />
                          )}
                        </div>

                        <div className="min-w-0 flex-1 space-y-1.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <Badge
                              variant={
                                auto.status === 'active'
                                  ? 'live'
                                  : auto.status === 'paused'
                                    ? 'secondary'
                                    : 'outline'
                              }
                            >
                              {auto.status === 'active'
                                ? 'LIVE'
                                : auto.status.toUpperCase()}
                            </Badge>

                            <span className="truncate text-sm font-semibold text-white">
                              {auto.name}
                            </span>
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5 text-xs text-zinc-400">
                            <Instagram className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
                            <span>
                              {formatTriggerSummary(
                                auto.trigger_type,
                                keywords.length > 0,
                              )}
                            </span>
                            {visibleKeywords.map((kw) => (
                              <span
                                key={kw}
                                className="rounded border border-violet-500/25 bg-violet-500/15 px-1.5 py-0.5 text-[11px] font-medium leading-none text-violet-300"
                              >
                                {kw}
                              </span>
                            ))}
                            {extraKeywords > 0 ? (
                              <span className="rounded border border-violet-500/25 bg-violet-500/15 px-1.5 py-0.5 text-[11px] font-medium leading-none text-violet-300">
                                +{extraKeywords}
                              </span>
                            ) : null}
                          </div>
                        </div>
                      </div>

                      {/* Runs */}
                      <div className="flex items-center justify-between text-xs lg:block">
                        <span className="text-zinc-500 lg:hidden">Runs</span>
                        <span className="font-medium tabular-nums text-zinc-200 lg:text-sm">
                          {auto.stats_executions.toLocaleString()}
                        </span>
                      </div>

                      {/* Success Rate */}
                      <div className="flex items-center justify-between text-xs lg:block">
                        <span className="text-zinc-500 lg:hidden">Success</span>
                        <span className="font-medium tabular-nums text-zinc-200 lg:text-sm">
                          {successRate}
                        </span>
                      </div>

                      {/* Modified */}
                      <div className="flex items-center justify-between text-xs lg:block">
                        <span className="text-zinc-500 lg:hidden">Modified</span>
                        <span className="text-zinc-400">
                          {formatRelativeTime(auto.updated_at)}
                        </span>
                      </div>

                      {/* Actions */}
                      <div className="flex flex-wrap items-center justify-end gap-1.5">
                        {canEdit && auto.trigger_type.includes('comment') ? (
                          <Button
                            variant="outline"
                            size="icon"
                            className="h-8 w-8"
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
                                ? 'Sync comments for this post/reel'
                                : 'Sync recent comments'
                            }
                          >
                            <RefreshCw
                              className={`h-3.5 w-3.5 ${
                                syncingAutomationId === auto.id ? 'animate-spin' : ''
                              }`}
                            />
                          </Button>
                        ) : null}

                        {canEdit ? (
                          <Switch
                            checked={auto.status === 'active'}
                            onCheckedChange={() => handleToggle(auto)}
                            title="Toggle live status"
                          />
                        ) : null}

                        <Button
                          variant="outline"
                          size="icon"
                          className="h-8 w-8"
                          asChild
                          title="Open in Workflow Builder"
                        >
                          <Link to={`/builder/${auto.id}`}>
                            <GitBranch className="h-3.5 w-3.5" />
                          </Link>
                        </Button>

                        {canEdit ? (
                          <>
                            <Button
                              variant="outline"
                              size="icon"
                              className="h-8 w-8"
                              onClick={() => {
                                setEditing(auto)
                                setDialogOpen(true)
                              }}
                              title="Edit"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </Button>
                            <Button
                              variant="outline"
                              size="icon"
                              className="h-8 w-8"
                              onClick={() => handleDuplicate(auto)}
                              title="Duplicate"
                            >
                              <Copy className="h-3.5 w-3.5" />
                            </Button>
                            <Button
                              variant="outline"
                              size="icon"
                              className="h-8 w-8 hover:border-rose-500/40 hover:bg-rose-500/10"
                              onClick={() => handleDelete(auto)}
                              title="Delete"
                            >
                              <Trash2 className="h-3.5 w-3.5 text-rose-400" />
                            </Button>
                          </>
                        ) : null}
                      </div>
                    </div>
                  )
                })}
              </div>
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
                <div className="divide-y divide-white/[0.06]">
                  {executions.map((exec) => (
                    <div
                      key={exec.id}
                      className="flex flex-wrap items-start justify-between gap-3 py-3 text-xs"
                    >
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <span className="font-medium text-white">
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
                        <p className="text-zinc-400">
                          Contact:{' '}
                          {exec.contact?.username
                            ? `@${exec.contact.username}`
                            : 'Unknown'}{' '}
                          · Trigger: {exec.trigger_type}
                          {exec.duration_ms != null ? ` · ${exec.duration_ms}ms` : ''}
                        </p>
                        {exec.error_message ? (
                          <p className="text-rose-400">
                            [{exec.error_code ?? 'ERROR'}] {exec.error_message}
                          </p>
                        ) : null}
                      </div>
                      <span className="text-zinc-500">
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
