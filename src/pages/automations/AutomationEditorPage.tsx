import * as React from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  ArrowLeft,
  BarChart3,
  Check,
  Film,
  GitBranch,
  History,
  Instagram,
  Loader2,
  MousePointerClick,
  Plus,
  RefreshCw,
  Send,
  Sparkles,
  UserPlus,
  X,
  Zap,
} from 'lucide-react'
import { z } from 'zod'
import { useAuth } from '@/app/providers/AuthProvider'
import { useWorkspace } from '@/app/providers/WorkspaceProvider'
import { cn, formatRelativeTime, safeErrorMessage } from '@/lib/utils'
import { fetchAnalyticsSummary } from '@/modules/analytics/analyticsService'
import {
  createAutomation,
  getAutomation,
  listAutomationExecutions,
  updateAutomation,
} from '@/modules/automations/automationService'
import {
  buildAutomationMessage,
  DEFAULT_PUBLIC_COMMENT_REPLIES,
  pickRandomPublicReply,
} from '@/modules/automations/matcher'
import {
  fetchAccountMedia,
  listInstagramAccounts,
  syncRecentComments,
  type CommentSyncResult,
} from '@/modules/instagram/instagramService'
import { ConnectInstagramButton } from '@/components/instagram/ConnectInstagramButton'
import type { LinkDisplayStyle, MatchMode, TriggerType } from '@/types/domain'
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
import { Input, Textarea } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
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

const automationSchema = z.object({
  name: z.string().min(2, 'Name is required').max(120),
  description: z.string().max(300).optional(),
  instagramAccountId: z.string().min(1, 'Select an Instagram account'),
  triggerType: z.enum([
    'post_comment',
    'reel_comment',
    'dm_received',
    'dm_keyword',
    'story_reply',
    'story_mention',
  ]),
  matchMode: z.enum(['any', 'all', 'exact', 'contains']),
  keywordsRaw: z.string(),
  excludedKeywordsRaw: z.string().optional(),
  caseSensitive: z.boolean(),
  targetMediaId: z.string().optional(),
  privateReplyText: z.string().min(1, 'Reply message is required').max(950),
  openingDmEnabled: z.boolean(),
  openingDmText: z.string().max(640).optional(),
  openingDmButtonText: z
    .string()
    .max(20, 'Button label must be 20 characters or less')
    .optional(),
  publicCommentReplyEnabled: z.boolean(),
  publicCommentReplies: z.array(z.string().max(400)),
  trackedUrl: z
    .string()
    .url('Enter a valid https:// URL')
    .optional()
    .or(z.literal('')),
  linkStyle: z.enum(['button', 'text']),
  linkButtonText: z
    .string()
    .max(20, 'Button label must be 20 characters or less')
    .optional(),
  tagNamesRaw: z.string().optional(),
  captureLead: z.boolean(),
  useAiReply: z.boolean(),
  isActive: z.boolean(),
})

type AutomationFormValues = z.infer<typeof automationSchema>

function parseCsv(value?: string): string[] {
  return (value ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
}

export function AutomationEditorPage() {
  const { automationId } = useParams()
  const isEditing = Boolean(automationId)
  const navigate = useNavigate()
  const qc = useQueryClient()
  const { user } = useAuth()
  const { activeWorkspace, canEdit } = useWorkspace()
  const { toast } = useToast()

  const [saving, setSaving] = React.useState(false)
  const [syncing, setSyncing] = React.useState(false)
  const [lastSync, setLastSync] = React.useState<CommentSyncResult | null>(null)
  const [activeReplyIdx, setActiveReplyIdx] = React.useState(0)
  const [initializedForKey, setInitializedForKey] = React.useState<string>('')

  const accountsQuery = useQuery({
    queryKey: ['instagram-accounts', activeWorkspace?.id],
    queryFn: () => listInstagramAccounts(activeWorkspace!.id),
    enabled: Boolean(activeWorkspace?.id),
  })

  const automationQuery = useQuery({
    queryKey: ['automation-detail', automationId],
    queryFn: () => getAutomation(automationId!),
    enabled: Boolean(automationId),
  })

  const analyticsQuery = useQuery({
    queryKey: ['analytics', activeWorkspace?.id, 30, 'all', automationId],
    queryFn: () =>
      fetchAnalyticsSummary({
        workspaceId: activeWorkspace!.id,
        days: 30,
        automationId: automationId!,
      }),
    enabled: Boolean(activeWorkspace?.id && automationId),
  })

  const executionsQuery = useQuery({
    queryKey: ['executions', activeWorkspace?.id, 'detail', automationId],
    queryFn: () =>
      listAutomationExecutions({
        workspaceId: activeWorkspace!.id,
        automationId: automationId!,
        limit: 25,
      }),
    enabled: Boolean(activeWorkspace?.id && automationId),
  })

  const allAccounts = accountsQuery.data ?? []
  const connectedAccounts = allAccounts.filter(
    (a) => a.status !== 'disconnected',
  )
  const accounts = isEditing ? allAccounts : connectedAccounts
  const editing = automationQuery.data ?? null

  const form = useForm<AutomationFormValues>({
    resolver: zodResolver(automationSchema),
    defaultValues: {
      name: '',
      description: '',
      instagramAccountId: accounts[0]?.id ?? '',
      triggerType: 'reel_comment',
      matchMode: 'any',
      keywordsRaw: 'GUIDE',
      excludedKeywordsRaw: '',
      caseSensitive: false,
      targetMediaId: '',
      privateReplyText:
        'Hey @{{username}}! Here is the free guide you asked for: {{link}}',
      openingDmEnabled: false,
      openingDmText:
        'Hey @{{username}}! 👋 Thanks so much for your interest. Tap below to get the link ✨',
      openingDmButtonText: 'Send me the link',
      publicCommentReplyEnabled: true,
      publicCommentReplies: [...DEFAULT_PUBLIC_COMMENT_REPLIES],
      trackedUrl: '',
      linkStyle: 'button',
      linkButtonText: 'Open Link',
      tagNamesRaw: '',
      captureLead: false,
      useAiReply: false,
      isActive: true,
    },
  })

  React.useEffect(() => {
    const key = isEditing
      ? editing
        ? `edit:${editing.id}:${editing.updated_at}`
        : ''
      : `new:${activeWorkspace?.id ?? ''}:${accounts[0]?.id ?? ''}`

    if (!key || initializedForKey === key) return

    if (isEditing && editing) {
      const savedReplies = (editing.simple_config.publicCommentReplies ?? [])
        .map((s) => s.trim())
        .filter(Boolean)
      if (
        savedReplies.length === 0 &&
        editing.simple_config.publicCommentReplyText?.trim()
      ) {
        savedReplies.push(editing.simple_config.publicCommentReplyText.trim())
      }
      const hasPublicReply =
        editing.simple_config.publicCommentReplyEnabled !== undefined
          ? Boolean(editing.simple_config.publicCommentReplyEnabled)
          : savedReplies.length > 0

      form.reset({
        name: editing.name,
        description: editing.description,
        instagramAccountId: editing.instagram_account_id,
        triggerType: editing.trigger_type,
        matchMode: editing.simple_config.matchMode ?? 'any',
        keywordsRaw: (editing.simple_config.keywords ?? []).join(', '),
        excludedKeywordsRaw: (
          editing.simple_config.excludedKeywords ?? []
        ).join(', '),
        caseSensitive: Boolean(editing.simple_config.caseSensitive),
        targetMediaId: editing.simple_config.targetMediaId ?? '',
        privateReplyText: editing.simple_config.privateReplyText ?? '',
        openingDmEnabled: Boolean(editing.simple_config.openingDmEnabled),
        openingDmText:
          editing.simple_config.openingDmText ||
          'Hey @{{username}}! 👋 Thanks so much for your interest. Tap below to get the link ✨',
        openingDmButtonText:
          editing.simple_config.openingDmButtonText || 'Send me the link',
        publicCommentReplyEnabled: hasPublicReply,
        publicCommentReplies:
          savedReplies.length > 0
            ? savedReplies
            : [...DEFAULT_PUBLIC_COMMENT_REPLIES],
        trackedUrl: editing.simple_config.trackedUrl ?? '',
        linkStyle: editing.simple_config.linkStyle ?? 'button',
        linkButtonText: editing.simple_config.linkButtonText ?? 'Open Link',
        tagNamesRaw: (editing.simple_config.tagNames ?? []).join(', '),
        captureLead: Boolean(editing.simple_config.captureLead),
        useAiReply: Boolean(editing.simple_config.useAiReply),
        isActive: editing.status === 'active',
      })
      setInitializedForKey(key)
      setActiveReplyIdx(0)
    } else if (!isEditing && accounts.length > 0) {
      form.reset({
        name: '',
        description: '',
        instagramAccountId: accounts[0]!.id,
        triggerType: 'reel_comment',
        matchMode: 'any',
        keywordsRaw: 'GUIDE',
        excludedKeywordsRaw: '',
        caseSensitive: false,
        targetMediaId: '',
        privateReplyText:
          'Hey @{{username}}! Here is the free guide you asked for: {{link}}',
        openingDmEnabled: false,
        openingDmText:
          'Hey @{{username}}! 👋 Thanks so much for your interest. Tap below to get the link ✨',
        openingDmButtonText: 'Send me the link',
        publicCommentReplyEnabled: true,
        publicCommentReplies: [...DEFAULT_PUBLIC_COMMENT_REPLIES],
        trackedUrl: '',
        linkStyle: 'button',
        linkButtonText: 'Open Link',
        tagNamesRaw: '',
        captureLead: false,
        useAiReply: false,
        isActive: true,
      })
      setInitializedForKey(key)
      setActiveReplyIdx(0)
    }
  }, [accounts, activeWorkspace?.id, editing, form, initializedForKey, isEditing])

  const selectedAccountId = form.watch('instagramAccountId')
  const triggerType = form.watch('triggerType')
  const targetMediaId = form.watch('targetMediaId')
  const watchedKeywordsRaw = form.watch('keywordsRaw')
  const watchedTrackedUrl = form.watch('trackedUrl')
  const watchedLinkStyle = form.watch('linkStyle')
  const watchedButtonText = form.watch('linkButtonText')
  const watchedReplyText = form.watch('privateReplyText')
  const openingDmEnabled = form.watch('openingDmEnabled')
  const watchedOpeningDmText = form.watch('openingDmText')
  const watchedOpeningDmButtonText = form.watch('openingDmButtonText')
  const publicReplyEnabled = form.watch('publicCommentReplyEnabled')
  const publicReplies = form.watch('publicCommentReplies')
  const isActive = form.watch('isActive')

  const mediaQuery = useQuery({
    queryKey: ['instagram-media', activeWorkspace?.id, selectedAccountId],
    queryFn: () => fetchAccountMedia(activeWorkspace!.id, selectedAccountId),
    enabled: Boolean(
      activeWorkspace?.id && selectedAccountId && triggerType.includes('comment'),
    ),
    staleTime: 60_000,
  })

  const mediaList = mediaQuery.data ?? []
  const selectedAccount =
    accounts.find((a) => a.id === selectedAccountId) ?? accounts[0] ?? null

  const dmPreview = React.useMemo(
    () =>
      buildAutomationMessage({
        template: watchedReplyText || '',
        username: 'alex',
        keyword: parseCsv(watchedKeywordsRaw)[0] ?? 'GUIDE',
        trackedUrl: watchedTrackedUrl?.trim() || '',
        linkStyle: watchedLinkStyle,
        linkButtonText: watchedButtonText,
      }),
    [
      watchedButtonText,
      watchedKeywordsRaw,
      watchedLinkStyle,
      watchedReplyText,
      watchedTrackedUrl,
    ],
  )

  const samplePublicReply = React.useMemo(
    () =>
      pickRandomPublicReply({
        enabled: publicReplyEnabled,
        replies: publicReplies,
        username: 'alex',
        keyword: parseCsv(watchedKeywordsRaw)[0] ?? 'GUIDE',
        randomFn: () => 0,
      }),
    [publicReplies, publicReplyEnabled, watchedKeywordsRaw],
  )

  const refreshQueries = async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ['automations'] }),
      qc.invalidateQueries({ queryKey: ['automation-detail', automationId] }),
      qc.invalidateQueries({ queryKey: ['executions'] }),
      qc.invalidateQueries({ queryKey: ['analytics'] }),
      qc.invalidateQueries({ queryKey: ['user-dm-quota'] }),
    ])
  }

  const onSubmit = async (values: AutomationFormValues) => {
    if (!activeWorkspace) return
    setSaving(true)
    try {
      const cleanedPublicReplies = values.publicCommentReplyEnabled
        ? values.publicCommentReplies.map((s) => s.trim()).filter(Boolean)
        : []

      const simpleConfig = {
        keywords: parseCsv(values.keywordsRaw),
        excludedKeywords: parseCsv(values.excludedKeywordsRaw),
        matchMode: values.matchMode as MatchMode,
        caseSensitive: values.caseSensitive,
        targetMediaId: values.targetMediaId?.trim() || null,
        privateReplyText: values.privateReplyText.trim(),
        openingDmEnabled: values.openingDmEnabled,
        openingDmText:
          values.openingDmText?.trim() ||
          'Hey @{{username}}! 👋 Thanks so much for your interest. Tap below to get the link ✨',
        openingDmButtonText:
          values.openingDmButtonText?.trim() || 'Send me the link',
        publicCommentReplyEnabled:
          values.publicCommentReplyEnabled && cleanedPublicReplies.length > 0,
        publicCommentReplies: cleanedPublicReplies,
        publicCommentReplyText: cleanedPublicReplies[0] ?? '',
        trackedUrl: values.trackedUrl?.trim() || '',
        linkStyle: values.linkStyle as LinkDisplayStyle,
        linkButtonText: values.linkButtonText?.trim() || 'Open Link',
        tagNames: parseCsv(values.tagNamesRaw),
        captureLead: values.captureLead,
        useAiReply: values.useAiReply,
      }

      if (isEditing && editing) {
        await updateAutomation(editing.id, {
          name: values.name,
          description: values.description ?? '',
          instagramAccountId: values.instagramAccountId,
          triggerType: values.triggerType as TriggerType,
          status: values.isActive ? 'active' : 'paused',
          simpleConfig,
        })
        await refreshQueries()
        toast({ title: 'Automation updated', variant: 'success' })
      } else {
        const created = await createAutomation({
          workspaceId: activeWorkspace.id,
          instagramAccountId: values.instagramAccountId,
          name: values.name,
          description: values.description ?? '',
          triggerType: values.triggerType as TriggerType,
          status: values.isActive ? 'active' : 'paused',
          simpleConfig,
          createdBy: user?.id,
        })
        await refreshQueries()
        toast({ title: 'Automation created', variant: 'success' })
        navigate(`/automations/${created.id}`, { replace: true })
      }
    } catch (err) {
      toast({
        title: 'Save failed',
        description: safeErrorMessage(err),
        variant: 'error',
      })
    } finally {
      setSaving(false)
    }
  }

  const handleSyncComments = async () => {
    if (!activeWorkspace || !editing) return
    setSyncing(true)
    try {
      const res = await syncRecentComments(activeWorkspace.id, editing.id)
      setLastSync(res)
      await refreshQueries()
      toast({
        title: `Synced "${editing.name}"`,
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
      setSyncing(false)
    }
  }

  if (isEditing && automationQuery.isLoading) {
    return (
      <div className="flex min-h-[45vh] items-center justify-center">
        <Loader2 className="h-5 w-5 animate-spin text-zinc-400" />
      </div>
    )
  }

  if (isEditing && !editing) {
    return (
      <EmptyState
        icon={Zap}
        title="Automation not found"
        description="This automation may have been deleted or belongs to another workspace."
        action={
          <Button size="sm" variant="outline" asChild>
            <Link to="/automations">Back to Automations</Link>
          </Button>
        }
      />
    )
  }

  if (!isEditing && accounts.length === 0 && !accountsQuery.isLoading) {
    return (
      <EmptyState
        icon={Instagram}
        title="Connect an Instagram account first"
        description="You need at least one connected Instagram Professional account before creating an automation."
        action={<ConnectInstagramButton size="sm" returnTo="/automations/new" />}
      />
    )
  }

  const analytics = analyticsQuery.data
  const executions = executionsQuery.data ?? []
  const maxSeriesExec = Math.max(
    1,
    ...(analytics?.series.map((s) => s.executions) ?? [1]),
  )
  const totalRuns = editing?.stats_executions ?? 0
  const successRate =
    totalRuns > 0
      ? `${Math.round(((editing?.stats_success ?? 0) / totalRuns) * 100)}%`
      : '—'

  return (
    <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6">
      {/* Top Action Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/[0.07] pb-5">
        <div className="min-w-0 space-y-1">
          <Link
            to="/automations"
            className="inline-flex items-center gap-1.5 text-xs text-zinc-400 transition-colors hover:text-white"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Automations
          </Link>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="truncate text-2xl font-bold tracking-tight text-white">
              {isEditing ? form.watch('name') || editing?.name : 'New Automation'}
            </h1>
            <Badge variant={isActive ? 'live' : 'secondary'}>
              {isActive ? 'LIVE' : 'PAUSED'}
            </Badge>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {isEditing && editing && triggerType.includes('comment') && canEdit ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={syncing}
              onClick={handleSyncComments}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} />
              {syncing ? 'Syncing...' : 'Sync Comments'}
            </Button>
          ) : null}

          {isEditing && editing ? (
            <Button type="button" variant="outline" size="sm" asChild>
              <Link to={`/builder/${editing.id}`}>
                <GitBranch className="h-3.5 w-3.5" />
                Workflow Builder
              </Link>
            </Button>
          ) : null}

          <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-white/[0.1] bg-[#141419] px-3 py-1.5 text-xs font-medium text-zinc-200">
            <span>{isActive ? 'Live' : 'Paused'}</span>
            <Switch
              checked={isActive}
              onCheckedChange={(v) => form.setValue('isActive', v)}
              disabled={!canEdit}
            />
          </label>

          {canEdit ? (
            <Button type="submit" size="sm" disabled={saving}>
              {saving ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Check className="h-3.5 w-3.5" />
              )}
              {saving
                ? 'Saving...'
                : isEditing
                  ? 'Save Changes'
                  : 'Create Automation'}
            </Button>
          ) : null}
        </div>
      </div>

      {lastSync ? (
        <Card className="border-violet-500/25 bg-[#15151d]">
          <CardContent className="flex flex-wrap items-center justify-between gap-2 p-3.5 text-xs">
            <span className="font-semibold text-white">
              Sync complete: {lastSync.scannedMedia} post(s) scanned ·{' '}
              {lastSync.totalCommentsSeen} comment(s) fetched · {lastSync.queued}{' '}
              queued · {lastSync.executed} triggered
            </span>
            <span className="text-zinc-400">
              Skipped: {lastSync.skippedSelf} self · {lastSync.skippedReplies}{' '}
              replies · {lastSync.skippedDuplicate} duplicate
            </span>
          </CardContent>
        </Card>
      ) : null}

      {/* Main 2-Column Split Layout */}
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_390px] xl:grid-cols-[minmax(0,1fr)_420px]">
        {/* Left Column: Configuration Cards */}
        <div className="space-y-5">
          {/* 1. Basics & Trigger */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Zap className="h-4 w-4 text-violet-400" />
                Trigger &amp; Targeting
              </CardTitle>
              <CardDescription>
                Choose what Instagram event triggers this automation and which keywords match.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="auto-name">Automation Name</Label>
                  <Input
                    id="auto-name"
                    placeholder="Free Guide Reel -> DM"
                    {...form.register('name')}
                  />
                  {form.formState.errors.name ? (
                    <p className="text-xs text-rose-400">
                      {form.formState.errors.name.message}
                    </p>
                  ) : null}
                </div>

                <div className="space-y-1.5">
                  <Label>Instagram Account</Label>
                  <Select
                    value={selectedAccountId}
                    onValueChange={(v) => form.setValue('instagramAccountId', v)}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="Select account" />
                    </SelectTrigger>
                    <SelectContent>
                      {accounts.map((acc) => (
                        <SelectItem key={acc.id} value={acc.id}>
                          @{acc.username}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label>Trigger Event</Label>
                  <Select
                    value={triggerType}
                    onValueChange={(v) =>
                      form.setValue('triggerType', v as TriggerType)
                    }
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="reel_comment">Reel Comments</SelectItem>
                      <SelectItem value="post_comment">Post Comments</SelectItem>
                      <SelectItem value="dm_keyword">DM Keywords</SelectItem>
                      <SelectItem value="dm_received">Any Incoming DM</SelectItem>
                      <SelectItem value="story_reply">Story Replies</SelectItem>
                      <SelectItem value="story_mention">Story Mentions</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label>Keyword Match Mode</Label>
                  <Select
                    value={form.watch('matchMode')}
                    onValueChange={(v) => form.setValue('matchMode', v as MatchMode)}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="any">Match Any Keyword (Contains)</SelectItem>
                      <SelectItem value="all">Match All Keywords</SelectItem>
                      <SelectItem value="exact">Exact Keyword Match</SelectItem>
                      <SelectItem value="contains">Contains Substring</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="keywordsRaw">Keywords (comma-separated)</Label>
                  <Input
                    id="keywordsRaw"
                    placeholder="GUIDE, LINK, SEND"
                    {...form.register('keywordsRaw')}
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="excludedKeywordsRaw">Excluded Keywords</Label>
                  <Input
                    id="excludedKeywordsRaw"
                    placeholder="spam, bot"
                    {...form.register('excludedKeywordsRaw')}
                  />
                </div>
              </div>

              {triggerType.includes('comment') && mediaList.length > 0 ? (
                <div className="space-y-2">
                  <Label>Specific Post or Reel (Optional)</Label>
                  <div className="flex gap-2.5 overflow-x-auto pb-1">
                    <button
                      type="button"
                      onClick={() => form.setValue('targetMediaId', '')}
                      className={cn(
                        'flex h-20 w-20 shrink-0 flex-col items-center justify-center gap-1 rounded-lg border text-[11px] font-medium transition-colors',
                        !targetMediaId
                          ? 'border-violet-500 bg-violet-500/15 text-violet-200'
                          : 'border-white/[0.08] bg-[#101014] text-zinc-400 hover:border-white/[0.18] hover:text-zinc-200',
                      )}
                    >
                      <Film className="h-4 w-4" />
                      <span>All Posts</span>
                    </button>

                    {mediaList.slice(0, 12).map((m) => {
                      const thumb = m.thumbnail_url ?? m.media_url
                      const selected = targetMediaId === m.id
                      return (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => form.setValue('targetMediaId', m.id)}
                          title={m.caption ?? m.id}
                          className={cn(
                            'group relative h-20 w-16 shrink-0 overflow-hidden rounded-lg border transition-all',
                            selected
                              ? 'border-violet-500 ring-2 ring-violet-500/40'
                              : 'border-white/[0.08] opacity-80 hover:border-white/[0.2] hover:opacity-100',
                          )}
                        >
                          {thumb ? (
                            <img
                              src={thumb}
                              alt=""
                              className="h-full w-full object-cover"
                            />
                          ) : (
                            <div className="flex h-full w-full items-center justify-center bg-[#181820] text-[10px] text-zinc-500">
                              Reel
                            </div>
                          )}
                          {selected ? (
                            <span className="absolute right-1 top-1 flex h-4 w-4 items-center justify-center rounded-full bg-violet-600 text-white">
                              <Check className="h-2.5 w-2.5" />
                            </span>
                          ) : null}
                        </button>
                      )
                    })}
                  </div>
                </div>
              ) : null}

              <label className="flex items-center justify-between rounded-lg border border-white/[0.07] bg-[#101014] px-3 py-2 text-xs">
                <span className="text-zinc-300">Case-sensitive keyword matching</span>
                <Switch
                  checked={form.watch('caseSensitive')}
                  onCheckedChange={(v) => form.setValue('caseSensitive', v)}
                />
              </label>
            </CardContent>
          </Card>

          {/* 2. Public Comment Replies (Rotation) */}
          {triggerType.includes('comment') ? (
            <Card>
              <CardHeader className="pb-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <CardTitle>Public Comment Replies</CardTitle>
                    <CardDescription className="mt-1">
                      Reply to their comments under the post. Multiple replies rotate at random.
                    </CardDescription>
                  </div>
                  <Switch
                    id="public-reply-toggle"
                    checked={publicReplyEnabled}
                    onCheckedChange={(checked) => {
                      form.setValue('publicCommentReplyEnabled', checked)
                      if (checked && publicReplies.length === 0) {
                        form.setValue('publicCommentReplies', [
                          ...DEFAULT_PUBLIC_COMMENT_REPLIES,
                        ])
                        setActiveReplyIdx(0)
                      }
                    }}
                  />
                </div>
              </CardHeader>

              {publicReplyEnabled ? (
                <CardContent className="space-y-2.5">
                  {publicReplies.map((replyVal, idx) => (
                    <div key={idx} className="flex items-center gap-2">
                      <Input
                        value={replyVal}
                        maxLength={400}
                        placeholder="e.g. Just sent it to your DMs ✨"
                        onFocus={() => setActiveReplyIdx(idx)}
                        onChange={(e) => {
                          const next = [...publicReplies]
                          next[idx] = e.target.value
                          form.setValue('publicCommentReplies', next)
                        }}
                        className="h-9 border-white/[0.09] bg-[#0f0f13] text-xs"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          if (publicReplies.length <= 1) {
                            form.setValue('publicCommentReplyEnabled', false)
                            return
                          }
                          const next = publicReplies.filter((_, i) => i !== idx)
                          form.setValue('publicCommentReplies', next)
                          setActiveReplyIdx(
                            Math.max(0, Math.min(activeReplyIdx, next.length - 1)),
                          )
                        }}
                        title="Remove reply"
                        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-white/[0.09] bg-[#0f0f13] text-zinc-400 transition-colors hover:border-white/[0.18] hover:text-white"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    {publicReplies.length < 10 ? (
                      <button
                        type="button"
                        onClick={() => {
                          const next = [...publicReplies, '']
                          form.setValue('publicCommentReplies', next)
                          setActiveReplyIdx(next.length - 1)
                        }}
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-dashed border-violet-500/40 bg-violet-500/10 px-3 text-xs font-medium text-violet-300 transition-colors hover:bg-violet-500/20"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        Add another reply
                      </button>
                    ) : null}

                    <button
                      type="button"
                      onClick={() => {
                        const targetIdx = Math.min(
                          activeReplyIdx,
                          Math.max(0, publicReplies.length - 1),
                        )
                        const current = publicReplies[targetIdx] ?? ''
                        const separator =
                          current && !current.endsWith(' ') ? ' ' : ''
                        const next = [...publicReplies]
                        next[targetIdx] = `${current}${separator}@{{username}}`
                        form.setValue('publicCommentReplies', next)
                      }}
                      className="inline-flex h-8 items-center rounded-lg border border-white/[0.1] bg-[#1a1a22] px-2.5 font-mono text-[11px] text-zinc-300 transition-colors hover:border-white/[0.2] hover:text-white"
                    >
                      {'{{username}}'}
                    </button>
                  </div>
                </CardContent>
              ) : null}
            </Card>
          ) : null}

          {/* 3. Opening DM (2-Step Postback) */}
          <Card>
            <CardHeader className="pb-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <CardTitle>An opening DM</CardTitle>
                  <CardDescription className="mt-1">
                    Send a tap button first; once the user taps it, Instagram sends a postback and delivers the final DM.
                  </CardDescription>
                </div>
                <Switch
                  id="opening-dm-toggle"
                  checked={openingDmEnabled}
                  onCheckedChange={(v) => form.setValue('openingDmEnabled', v)}
                />
              </div>
            </CardHeader>

            {openingDmEnabled ? (
              <CardContent className="space-y-3 border-t border-white/[0.07] pt-4">
                <div className="space-y-1.5">
                  <Label htmlFor="openingDmText">
                    Opening DM Message{' '}
                    <span className="font-normal text-muted-foreground">
                      (supports {'{{username}}'})
                    </span>
                  </Label>
                  <Textarea
                    id="openingDmText"
                    rows={2}
                    {...form.register('openingDmText')}
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="openingDmButtonText">
                    Opening Button Label{' '}
                    <span className="font-normal text-muted-foreground">
                      (max 20 chars)
                    </span>
                  </Label>
                  <Input
                    id="openingDmButtonText"
                    maxLength={20}
                    placeholder="Send me the link"
                    {...form.register('openingDmButtonText')}
                  />
                  {form.formState.errors.openingDmButtonText ? (
                    <p className="text-xs text-rose-400">
                      {form.formState.errors.openingDmButtonText.message}
                    </p>
                  ) : null}
                </div>
              </CardContent>
            ) : null}
          </Card>

          {/* 4. Final DM & Link Configuration */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Send className="h-4 w-4 text-violet-400" />
                {openingDmEnabled ? 'Final DM & Link' : 'DM Message & Link'}
              </CardTitle>
              <CardDescription>
                Configure the message body and optional tracked URL button card.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="privateReplyText">
                  {openingDmEnabled ? 'Final DM Message' : 'DM / Private Reply Message'}{' '}
                  <span className="font-normal text-muted-foreground">
                    (supports {'{{username}}'} and {'{{link}}'})
                  </span>
                </Label>
                <Textarea
                  id="privateReplyText"
                  rows={4}
                  {...form.register('privateReplyText')}
                />
                {form.formState.errors.privateReplyText ? (
                  <p className="text-xs text-rose-400">
                    {form.formState.errors.privateReplyText.message}
                  </p>
                ) : null}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="trackedUrl">Optional Tracked Link URL</Label>
                <Input
                  id="trackedUrl"
                  placeholder="https://yoursite.com/guide"
                  {...form.register('trackedUrl')}
                />
                {form.formState.errors.trackedUrl ? (
                  <p className="text-xs text-rose-400">
                    {form.formState.errors.trackedUrl.message}
                  </p>
                ) : null}
              </div>

              {watchedTrackedUrl?.trim() ? (
                <div className="grid gap-3 rounded-lg border border-white/[0.08] bg-[#101014] p-3.5 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label>Link Display Style</Label>
                    <Select
                      value={watchedLinkStyle}
                      onValueChange={(v) =>
                        form.setValue('linkStyle', v as LinkDisplayStyle)
                      }
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="button">
                          Interactive Button Card
                        </SelectItem>
                        <SelectItem value="text">
                          Formatted Text (Spaced Link)
                        </SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  {watchedLinkStyle === 'button' ? (
                    <div className="space-y-1.5">
                      <Label htmlFor="linkButtonText">
                        Button Label{' '}
                        <span className="font-normal text-muted-foreground">
                          (max 20 chars)
                        </span>
                      </Label>
                      <Input
                        id="linkButtonText"
                        maxLength={20}
                        placeholder="Open Link"
                        {...form.register('linkButtonText')}
                      />
                      {form.formState.errors.linkButtonText ? (
                        <p className="text-xs text-rose-400">
                          {form.formState.errors.linkButtonText.message}
                        </p>
                      ) : null}
                    </div>
                  ) : null}

                  {watchedLinkStyle === 'button' &&
                  triggerType.includes('comment') &&
                  !openingDmEnabled ? (
                    <p className="text-[11px] text-zinc-400 sm:col-span-2">
                      Note: Meta allows button cards in initial Comment-to-DM replies when the commenter follows you; switch to Formatted Text (or enable An opening DM) for non-followers.
                    </p>
                  ) : null}
                </div>
              ) : null}
            </CardContent>
          </Card>

          {/* 5. CRM & AI Options */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-violet-400" />
                CRM &amp; AI Options
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="space-y-1.5">
                <Label htmlFor="tagNamesRaw">Auto-Tag Contact</Label>
                <Input
                  id="tagNamesRaw"
                  placeholder="lead, guide-download"
                  {...form.register('tagNamesRaw')}
                />
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <label className="flex cursor-pointer items-center justify-between rounded-lg border border-white/[0.07] bg-[#101014] px-3 py-2.5 text-xs">
                  <span>Capture as CRM Lead</span>
                  <Switch
                    checked={form.watch('captureLead')}
                    onCheckedChange={(v) => form.setValue('captureLead', v)}
                  />
                </label>
                <label className="flex cursor-pointer items-center justify-between rounded-lg border border-white/[0.07] bg-[#101014] px-3 py-2.5 text-xs">
                  <span>AI Assistant Reply</span>
                  <Switch
                    checked={form.watch('useAiReply')}
                    onCheckedChange={(v) => form.setValue('useAiReply', v)}
                  />
                </label>
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Right Column: Sticky Live Phone Preview + Automation Analytics */}
        <div className="space-y-5 lg:sticky lg:top-20">
          {/* Instagram Phone Preview */}
          <Card className="overflow-hidden">
            <CardHeader className="border-b border-white/[0.07] py-3.5">
              <CardTitle className="flex items-center justify-between text-xs uppercase tracking-wider text-zinc-400">
                <span>Live Instagram DM Preview</span>
                <span className="font-normal normal-case text-zinc-500">
                  @{selectedAccount?.username ?? 'account'}
                </span>
              </CardTitle>
            </CardHeader>
            <CardContent className="bg-[#0b0b0e] p-4">
              {/* Mini Phone Header */}
              <div className="mb-4 flex items-center gap-2.5 border-b border-white/[0.06] pb-3">
                {selectedAccount?.profile_picture_url ? (
                  <img
                    src={selectedAccount.profile_picture_url}
                    alt={selectedAccount.username}
                    className="h-7 w-7 rounded-full object-cover"
                  />
                ) : (
                  <div className="flex h-7 w-7 items-center justify-center rounded-full bg-white/[0.08] text-xs font-semibold text-white">
                    {(selectedAccount?.username ?? 'S').slice(0, 1).toUpperCase()}
                  </div>
                )}
                <div className="min-w-0">
                  <p className="truncate text-xs font-semibold text-white">
                    {selectedAccount?.username ?? 'your_account'}
                  </p>
                  <p className="text-[10px] text-zinc-500">Instagram Direct</p>
                </div>
              </div>

              {triggerType.includes('comment') && samplePublicReply ? (
                <div className="mb-4 rounded-lg border border-white/[0.07] bg-[#141419] p-2.5 text-[11px]">
                  <p className="text-zinc-400">
                    <span className="font-semibold text-zinc-200">@alex</span>{' '}
                    commented:{' '}
                    <span className="text-violet-300">
                      {parseCsv(watchedKeywordsRaw)[0] ?? 'GUIDE'}
                    </span>
                  </p>
                  <p className="mt-1 text-zinc-300">
                    ↳ Public reply: {samplePublicReply}
                  </p>
                </div>
              ) : null}

              <div className="space-y-3">
                {openingDmEnabled ? (
                  <>
                    <div className="max-w-[88%] overflow-hidden rounded-2xl border border-white/[0.08] bg-[#1b1b22] text-xs">
                      <div className="whitespace-pre-wrap px-3.5 py-2.5 text-zinc-100">
                        {(watchedOpeningDmText || '')
                          .replaceAll('{{username}}', 'alex')
                          .trim() || 'Tap below to get the link ✨'}
                      </div>
                      <div className="border-t border-white/[0.08] bg-white/[0.04] px-3 py-2 text-center font-medium text-white">
                        {(watchedOpeningDmButtonText || 'Send me the link').slice(0, 20)}
                      </div>
                    </div>

                    <div className="flex justify-end">
                      <div className="rounded-2xl bg-sky-500 px-3.5 py-2 text-xs font-medium text-white">
                        {(watchedOpeningDmButtonText || 'Send me the link').slice(0, 20)}
                      </div>
                    </div>
                  </>
                ) : null}

                <div className="max-w-[88%] overflow-hidden rounded-2xl border border-white/[0.08] bg-[#1b1b22] text-xs">
                  <div className="whitespace-pre-wrap px-3.5 py-2.5 text-zinc-100">
                    {dmPreview.text}
                  </div>
                  {dmPreview.button ? (
                    <div className="border-t border-white/[0.08] bg-white/[0.04] px-3 py-2 text-center font-medium text-white">
                      {dmPreview.button.title}
                    </div>
                  ) : null}
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Automation Performance & Recent Logs */}
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="flex items-center gap-2 text-sm">
                <BarChart3 className="h-4 w-4 text-violet-400" />
                Automation Analytics
              </CardTitle>
              <CardDescription>
                {isEditing
                  ? 'Last 30 days performance and recent webhook runs.'
                  : 'Live stats and execution logs appear here after you save and activate.'}
              </CardDescription>
            </CardHeader>

            {isEditing ? (
              <CardContent className="space-y-4">
                <div className="grid grid-cols-2 gap-2.5">
                  <div className="rounded-lg border border-white/[0.07] bg-[#101014] p-3">
                    <p className="text-[11px] text-zinc-400">Total Runs</p>
                    <p className="mt-1 text-lg font-bold tabular-nums text-white">
                      {totalRuns.toLocaleString()}
                    </p>
                  </div>
                  <div className="rounded-lg border border-white/[0.07] bg-[#101014] p-3">
                    <p className="text-[11px] text-zinc-400">Success Rate</p>
                    <p className="mt-1 text-lg font-bold tabular-nums text-emerald-400">
                      {successRate}
                    </p>
                  </div>
                  <div className="rounded-lg border border-white/[0.07] bg-[#101014] p-3">
                    <p className="flex items-center gap-1 text-[11px] text-zinc-400">
                      <MousePointerClick className="h-3 w-3" />
                      Link Clicks
                    </p>
                    <p className="mt-1 text-lg font-bold tabular-nums text-white">
                      {(analytics?.linkClicks ?? 0).toLocaleString()}
                    </p>
                  </div>
                  <div className="rounded-lg border border-white/[0.07] bg-[#101014] p-3">
                    <p className="flex items-center gap-1 text-[11px] text-zinc-400">
                      <UserPlus className="h-3 w-3" />
                      Leads Captured
                    </p>
                    <p className="mt-1 text-lg font-bold tabular-nums text-white">
                      {(analytics?.leadsCaptured ?? 0).toLocaleString()}
                    </p>
                  </div>
                </div>

                <Tabs defaultValue="chart" className="w-full">
                  <TabsList className="grid w-full grid-cols-2">
                    <TabsTrigger value="chart">Activity</TabsTrigger>
                    <TabsTrigger value="logs">
                      <History className="mr-1.5 h-3 w-3" />
                      Logs ({executions.length})
                    </TabsTrigger>
                  </TabsList>

                  <TabsContent value="chart" className="pt-2">
                    {analytics && analytics.series.length > 0 ? (
                      <div className="space-y-2">
                        <div className="flex h-24 items-end gap-1 rounded-lg border border-white/[0.06] bg-[#0e0e13] px-2 pb-2 pt-3">
                          {analytics.series.slice(-14).map((pt) => {
                            const h =
                              pt.executions > 0
                                ? Math.max(
                                    12,
                                    Math.round((pt.executions / maxSeriesExec) * 100),
                                  )
                                : 4
                            return (
                              <div
                                key={pt.date}
                                className="flex flex-1 flex-col items-center justify-end"
                                title={`${pt.date}: ${pt.succeeded} ok / ${pt.failed} failed`}
                              >
                                <div
                                  className={cn(
                                    'w-full rounded-sm',
                                    pt.executions > 0
                                      ? 'bg-violet-500/80'
                                      : 'bg-white/[0.07]',
                                  )}
                                  style={{ height: `${h}%` }}
                                />
                              </div>
                            )
                          })}
                        </div>
                        <p className="text-center text-[11px] text-zinc-500">
                          Last 14 days · {analytics.clickThroughRate}% link CTR
                        </p>
                      </div>
                    ) : null}
                  </TabsContent>

                  <TabsContent value="logs" className="pt-2">
                    {executions.length === 0 ? (
                      <p className="py-4 text-center text-xs text-zinc-500">
                        No runs recorded for this automation yet.
                      </p>
                    ) : (
                      <div className="max-h-60 divide-y divide-white/[0.06] overflow-y-auto rounded-lg border border-white/[0.07] bg-[#101014]">
                        {executions.map((exec) => (
                          <div key={exec.id} className="space-y-1 p-2.5 text-[11px]">
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-medium text-zinc-200">
                                {exec.contact?.username
                                  ? `@${exec.contact.username}`
                                  : 'Instagram User'}
                              </span>
                              <div className="flex items-center gap-1.5">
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
                                <span className="text-zinc-500">
                                  {formatRelativeTime(exec.created_at)}
                                </span>
                              </div>
                            </div>
                            {exec.error_message ? (
                              <p className="text-rose-400">{exec.error_message}</p>
                            ) : null}
                          </div>
                        ))}
                      </div>
                    )}
                  </TabsContent>
                </Tabs>
              </CardContent>
            ) : null}
          </Card>
        </div>
      </div>
    </form>
  )
}
