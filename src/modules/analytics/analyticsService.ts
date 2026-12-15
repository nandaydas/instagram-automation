import { supabase } from '@/lib/supabase'

export interface AnalyticsFilter {
  workspaceId: string
  days: number
  accountId?: string
  automationId?: string
}

export interface DailySeriesPoint {
  date: string
  executions: number
  succeeded: number
  failed: number
  clicks: number
  dms: number
  newContacts: number
  cumulativeContacts: number
}

export interface AnalyticsSummary {
  connectedAccounts: number
  activeAutomations: number
  commentsProcessed: number
  privateRepliesSent: number
  dmsSent: number
  incomingMessages: number
  conversationsCount: number
  totalContacts: number
  contactsGrowthInWindow: number
  executionsTotal: number
  executionsSucceeded: number
  executionsFailed: number
  leadsCaptured: number
  linkClicks: number
  clickThroughRate: number
  series: DailySeriesPoint[]
}

export async function fetchAnalyticsSummary(
  filter: AnalyticsFilter,
): Promise<AnalyticsSummary> {
  const { data, error } = await supabase.rpc('get_workspace_analytics', {
    p_workspace_id: filter.workspaceId,
    p_days: filter.days,
    p_account_id:
      filter.accountId && filter.accountId !== 'all' ? filter.accountId : null,
    p_automation_id:
      filter.automationId && filter.automationId !== 'all'
        ? filter.automationId
        : null,
  })

  if (error) throw error

  const res = (data ?? {}) as Partial<AnalyticsSummary>
  return {
    connectedAccounts: Number(res.connectedAccounts ?? 0),
    activeAutomations: Number(res.activeAutomations ?? 0),
    commentsProcessed: Number(res.commentsProcessed ?? 0),
    privateRepliesSent: Number(res.privateRepliesSent ?? 0),
    dmsSent: Number(res.dmsSent ?? 0),
    incomingMessages: Number(res.incomingMessages ?? 0),
    conversationsCount: Number(res.conversationsCount ?? 0),
    totalContacts: Number(res.totalContacts ?? 0),
    contactsGrowthInWindow: Number(res.contactsGrowthInWindow ?? 0),
    executionsTotal: Number(res.executionsTotal ?? 0),
    executionsSucceeded: Number(res.executionsSucceeded ?? 0),
    executionsFailed: Number(res.executionsFailed ?? 0),
    leadsCaptured: Number(res.leadsCaptured ?? 0),
    linkClicks: Number(res.linkClicks ?? 0),
    clickThroughRate: Number(res.clickThroughRate ?? 0),
    series: Array.isArray(res.series) ? res.series : [],
  }
}
