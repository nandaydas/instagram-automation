import * as React from 'react'
import { useQuery } from '@tanstack/react-query'
import { useWorkspace } from '@/app/providers/WorkspaceProvider'
import { fetchAnalyticsSummary } from '@/modules/analytics/analyticsService'
import { listAutomations } from '@/modules/automations/automationService'
import { listInstagramAccounts } from '@/modules/instagram/instagramService'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'

export function AnalyticsPage() {
  const { activeWorkspace } = useWorkspace()
  const [days, setDays] = React.useState('30')
  const [accountId, setAccountId] = React.useState('all')
  const [automationId, setAutomationId] = React.useState('all')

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

  const analyticsQuery = useQuery({
    queryKey: ['analytics', activeWorkspace?.id, days, accountId, automationId],
    queryFn: () =>
      fetchAnalyticsSummary({
        workspaceId: activeWorkspace!.id,
        days: Number(days),
        accountId,
        automationId,
      }),
    enabled: Boolean(activeWorkspace?.id),
  })

  const data = analyticsQuery.data
  const maxExec = Math.max(
    1,
    ...(data?.series.map((s) => s.executions) ?? [1]),
  )

  const kpis = [
    { label: 'Comments Processed', value: data?.commentsProcessed ?? 0 },
    { label: 'Private Replies Sent', value: data?.privateRepliesSent ?? 0 },
    { label: 'DMs Sent', value: data?.dmsSent ?? 0 },
    { label: 'Incoming Messages', value: data?.incomingMessages ?? 0 },
    { label: 'Automation Runs', value: data?.executionsTotal ?? 0 },
    { label: 'Successful Runs', value: data?.executionsSucceeded ?? 0 },
    { label: 'Failed Runs', value: data?.executionsFailed ?? 0 },
    { label: 'Leads Captured', value: data?.leadsCaptured ?? 0 },
    { label: 'Link Clicks', value: data?.linkClicks ?? 0 },
    { label: 'Click-Through Rate', value: `${data?.clickThroughRate ?? 0}%` },
  ]

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Analytics</h1>
          <p className="text-xs text-muted-foreground">
            Live execution metrics, replies, leads, and tracked link CTR.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Select value={days} onValueChange={setDays}>
            <SelectTrigger className="w-32 text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="7">Last 7 days</SelectItem>
              <SelectItem value="30">Last 30 days</SelectItem>
              <SelectItem value="90">Last 90 days</SelectItem>
            </SelectContent>
          </Select>

          <Select value={accountId} onValueChange={setAccountId}>
            <SelectTrigger className="w-44 text-xs">
              <SelectValue placeholder="All accounts" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All accounts</SelectItem>
              {(accountsQuery.data ?? []).map((acc) => (
                <SelectItem key={acc.id} value={acc.id}>
                  @{acc.username}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select value={automationId} onValueChange={setAutomationId}>
            <SelectTrigger className="w-48 text-xs">
              <SelectValue placeholder="All automations" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All automations</SelectItem>
              {(automationsQuery.data ?? []).map((auto) => (
                <SelectItem key={auto.id} value={auto.id}>
                  {auto.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {kpis.map((k) => (
          <Card key={k.label}>
            <CardHeader className="pb-1.5">
              <CardTitle className="text-xs font-medium text-muted-foreground">
                {k.label}
              </CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-xl font-semibold tracking-tight">
                {analyticsQuery.isLoading ? '—' : k.value}
              </p>
            </CardContent>
          </Card>
        ))}
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Daily Automation Executions</CardTitle>
          <CardDescription>
            Succeeded vs failed runs over the selected period.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="flex h-52 items-end gap-1.5 pt-4">
            {(data?.series ?? []).map((pt) => {
              const heightPct = Math.round((pt.executions / maxExec) * 100)
              return (
                <div
                  key={pt.date}
                  className="group relative flex h-full flex-1 flex-col items-center justify-end"
                  title={`${pt.date}: ${pt.executions} runs (${pt.succeeded} ok, ${pt.failed} failed, ${pt.clicks} clicks)`}
                >
                  <div
                    className="w-full rounded-t-sm bg-primary/80 transition-all group-hover:bg-primary"
                    style={{
                      height: `${pt.executions > 0 ? Math.max(8, heightPct) : 2}%`,
                      opacity: pt.executions > 0 ? 1 : 0.18,
                    }}
                  />
                </div>
              )
            })}
          </div>
          <div className="mt-2 flex justify-between text-[11px] text-muted-foreground">
            <span>{data?.series[0]?.date ?? ''}</span>
            <span>{data?.series[data.series.length - 1]?.date ?? ''}</span>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
