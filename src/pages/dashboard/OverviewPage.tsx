import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import {
  Activity,
  ArrowUpRight,
  CheckCircle2,
  Inbox,
  Instagram,
  MessageSquare,
  Send,
  UserPlus,
  Zap,
} from 'lucide-react'
import { useWorkspace } from '@/app/providers/WorkspaceProvider'
import { formatRelativeTime } from '@/lib/utils'
import { fetchAnalyticsSummary } from '@/modules/analytics/analyticsService'
import {
  listAutomationExecutions,
  listAutomations,
} from '@/modules/automations/automationService'
import { listInstagramAccounts } from '@/modules/instagram/instagramService'
import { ConnectInstagramButton } from '@/components/instagram/ConnectInstagramButton'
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
import { GrowthActivityChart } from '@/components/dashboard/GrowthActivityChart'

export function OverviewPage() {
  const { activeWorkspace } = useWorkspace()

  const weeklyQuery = useQuery({
    queryKey: ['analytics', activeWorkspace?.id, 7],
    queryFn: () =>
      fetchAnalyticsSummary({
        workspaceId: activeWorkspace!.id,
        days: 7,
      }),
    enabled: Boolean(activeWorkspace?.id),
  })

  const analyticsQuery = useQuery({
    queryKey: ['analytics', activeWorkspace?.id, 30],
    queryFn: () =>
      fetchAnalyticsSummary({
        workspaceId: activeWorkspace!.id,
        days: 30,
      }),
    enabled: Boolean(activeWorkspace?.id),
  })

  const executionsQuery = useQuery({
    queryKey: ['executions', activeWorkspace?.id, 'overview'],
    queryFn: () =>
      listAutomationExecutions({
        workspaceId: activeWorkspace!.id,
        limit: 10,
      }),
    enabled: Boolean(activeWorkspace?.id),
  })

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

  const connectedAccounts = (accountsQuery.data ?? []).filter(
    (a) => a.status !== 'disconnected',
  )
  const primaryAccount = connectedAccounts[0] ?? null
  const hasConnectedAccount = Boolean(primaryAccount)
  const hasAutomation = (automationsQuery.data ?? []).length > 0
  const showSetupGuide =
    !accountsQuery.isLoading &&
    !automationsQuery.isLoading &&
    (!hasConnectedAccount || !hasAutomation)
  const completedSteps = (hasConnectedAccount ? 1 : 0) + (hasAutomation ? 1 : 0)

  const summary = analyticsQuery.data
  const executions = executionsQuery.data ?? []

  const metrics = [
    {
      label: 'Connected Accounts',
      value: summary?.connectedAccounts ?? 0,
      icon: Instagram,
    },
    {
      label: 'Active Automations',
      value: summary?.activeAutomations ?? 0,
      icon: Zap,
    },
    {
      label: 'Comments Processed',
      value: summary?.commentsProcessed ?? 0,
      icon: MessageSquare,
    },
    {
      label: 'DMs Sent',
      value: summary?.dmsSent ?? 0,
      icon: Send,
    },
    {
      label: 'Conversations',
      value: summary?.conversationsCount ?? 0,
      icon: Inbox,
    },
    {
      label: 'Leads Captured',
      value: summary?.leadsCaptured ?? 0,
      icon: UserPlus,
    },
    {
      label: 'Successful Executions',
      value: summary?.executionsSucceeded ?? 0,
      icon: CheckCircle2,
    },
  ]

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/[0.07] pb-5">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white">Home</h1>
          <p className="mt-1 text-xs text-zinc-400">
            Last 30 days across {activeWorkspace?.name}
          </p>
        </div>
        {hasConnectedAccount ? (
          <Button size="sm" asChild>
            <Link to="/automations/new">
              New automation
              <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>
          </Button>
        ) : (
          <ConnectInstagramButton size="sm" returnTo="/" />
        )}
      </div>

      {/* First-Run Onboarding Guide */}
      {showSetupGuide ? (
        <Card className="border-violet-500/25 bg-[#121218]">
          <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 pb-3">
            <div>
              <CardTitle className="text-sm font-semibold text-white">
                {!hasConnectedAccount
                  ? 'Connect your Instagram account to get started'
                  : 'Create your first automation'}
              </CardTitle>
              <CardDescription>
                {!primaryAccount
                  ? 'Link an Instagram Business or Creator account to automate comment replies and DMs.'
                  : `@${primaryAccount.username} is connected. Set up a Comment-to-DM rule to go live.`}
              </CardDescription>
            </div>
            <Badge variant="secondary" className="tabular-nums">
              {completedSteps} of 2 completed
            </Badge>
          </CardHeader>
          <CardContent className="grid gap-3 md:grid-cols-2">
            <div
              className={
                hasConnectedAccount
                  ? 'flex flex-col justify-between gap-3 rounded-lg border border-white/[0.07] bg-[#16161d]/70 p-4'
                  : 'flex flex-col justify-between gap-3 rounded-lg border border-violet-500/35 bg-[#16161f] p-4'
              }
            >
              <div className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-white">
                    1. Connect Instagram
                  </span>
                  {primaryAccount ? (
                    <Badge variant="success" className="gap-1">
                      <CheckCircle2 className="h-3 w-3" />
                      @{primaryAccount.username}
                    </Badge>
                  ) : (
                    <Badge variant="outline">Next step</Badge>
                  )}
                </div>
                <p className="text-xs text-zinc-400">
                  {hasConnectedAccount
                    ? 'Your Instagram Professional account is linked and receiving webhooks.'
                    : 'Authorize your Instagram Business or Creator account via official Instagram Login.'}
                </p>
              </div>
              {!hasConnectedAccount ? (
                <div>
                  <ConnectInstagramButton size="sm" returnTo="/" />
                </div>
              ) : null}
            </div>

            <div
              className={
                hasConnectedAccount
                  ? 'flex flex-col justify-between gap-3 rounded-lg border border-violet-500/35 bg-[#16161f] p-4'
                  : 'flex flex-col justify-between gap-3 rounded-lg border border-white/[0.07] bg-[#141419]/60 p-4 opacity-75'
              }
            >
              <div className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-white">
                    2. Create Comment-to-DM automation
                  </span>
                  {hasConnectedAccount ? (
                    <Badge variant="outline">Next step</Badge>
                  ) : null}
                </div>
                <p className="text-xs text-zinc-400">
                  Pick a reel or post, choose a keyword trigger, and customize the
                  DM reply.
                </p>
              </div>
              {hasConnectedAccount ? (
                <div>
                  <Button size="sm" asChild>
                    <Link to="/automations/new">
                      <Zap className="h-3.5 w-3.5" />
                      Create Automation
                    </Link>
                  </Button>
                </div>
              ) : null}
            </div>
          </CardContent>
        </Card>
      ) : null}

      {/* 7-Day Growth & Automated DMs Chart */}
      <GrowthActivityChart
        totalContacts={weeklyQuery.data?.totalContacts ?? 0}
        contactsGrowthInWindow={weeklyQuery.data?.contactsGrowthInWindow ?? 0}
        dmsSent={weeklyQuery.data?.dmsSent ?? 0}
        series={weeklyQuery.data?.series ?? []}
        loading={weeklyQuery.isLoading}
      />

      {/* KPI Grid */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {metrics.map((m) => {
          const Icon = m.icon
          return (
            <Card key={m.label} className="transition-colors hover:border-white/[0.15]">
              <CardHeader className="flex flex-row items-center justify-between pb-2">
                <CardTitle className="text-xs font-medium text-zinc-400">
                  {m.label}
                </CardTitle>
                <div className="flex h-7 w-7 items-center justify-center rounded-lg border border-white/[0.07] bg-white/[0.03]">
                  <Icon className="h-3.5 w-3.5 text-violet-400" />
                </div>
              </CardHeader>
              <CardContent>
                <div className="text-2xl font-bold tracking-tight text-white">
                  {analyticsQuery.isLoading ? '—' : m.value.toLocaleString()}
                </div>
              </CardContent>
            </Card>
          )
        })}
      </div>

      {/* Recent Activity */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <div>
            <CardTitle>Recent Activity</CardTitle>
            <CardDescription>
              Latest automation runs triggered by comments, DMs, and stories.
            </CardDescription>
          </div>
          <Button variant="ghost" size="sm" asChild>
            <Link to="/automations">View all</Link>
          </Button>
        </CardHeader>
        <CardContent>
          {executions.length === 0 ? (
            <EmptyState
              icon={Activity}
              title={
                hasConnectedAccount
                  ? 'No automation activity yet'
                  : 'No Instagram account connected'
              }
              description={
                hasConnectedAccount
                  ? 'Activate a Comment-to-DM or DM keyword automation to see live runs here.'
                  : 'Connect an Instagram Professional account to start automating comments and DMs.'
              }
              action={
                hasConnectedAccount ? (
                  <Button size="sm" variant="outline" asChild>
                    <Link to="/automations/new">Create Automation</Link>
                  </Button>
                ) : (
                  <ConnectInstagramButton
                    size="sm"
                    variant="outline"
                    returnTo="/"
                  />
                )
              }
            />
          ) : (
            <div className="divide-y">
              {executions.map((exec) => (
                <div
                  key={exec.id}
                  className="flex flex-wrap items-center justify-between gap-2 py-3 text-xs"
                >
                  <div className="min-w-0">
                    <span className="font-medium">
                      {exec.automation?.name ?? 'Automation'}
                    </span>
                    <p className="mt-0.5 text-muted-foreground">
                      Trigger: {exec.trigger_type} · Contact:{' '}
                      {exec.contact?.username ? `@${exec.contact.username}` : 'Unknown'}
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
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
                    <span className="text-muted-foreground">
                      {formatRelativeTime(exec.created_at)}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
