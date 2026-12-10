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
  const sinceIso = new Date(
    Date.now() - filter.days * 24 * 60 * 60 * 1000,
  ).toISOString()

  const accountsQuery = supabase
    .from('instagram_accounts')
    .select('id, status')
    .eq('workspace_id', filter.workspaceId)
    .neq('status', 'disconnected')

  const automationsQuery = supabase
    .from('automations')
    .select('id, status')
    .eq('workspace_id', filter.workspaceId)
    .eq('status', 'active')

  let executionsQuery = supabase
    .from('automation_executions')
    .select('id, trigger_type, status, actions_taken, created_at, instagram_account_id, automation_id')
    .eq('workspace_id', filter.workspaceId)
    .gte('created_at', sinceIso)

  let webhookQuery = supabase
    .from('webhook_events')
    .select('id, event_type, received_at, instagram_account_id')
    .eq('workspace_id', filter.workspaceId)
    .gte('received_at', sinceIso)

  const messagesQuery = supabase
    .from('conversation_messages')
    .select('id, direction, message_type, sent_at')
    .eq('workspace_id', filter.workspaceId)
    .gte('sent_at', sinceIso)

  let conversationsQuery = supabase
    .from('conversations')
    .select('id, instagram_account_id')
    .eq('workspace_id', filter.workspaceId)

  let leadsQuery = supabase
    .from('leads')
    .select('id, automation_id, captured_at')
    .eq('workspace_id', filter.workspaceId)
    .gte('captured_at', sinceIso)

  let clicksQuery = supabase
    .from('link_clicks')
    .select('id, automation_id, clicked_at')
    .eq('workspace_id', filter.workspaceId)
    .gte('clicked_at', sinceIso)

  let contactsQuery = supabase
    .from('contacts')
    .select('id, first_interaction_at, instagram_account_id')
    .eq('workspace_id', filter.workspaceId)

  if (filter.accountId && filter.accountId !== 'all') {
    executionsQuery = executionsQuery.eq('instagram_account_id', filter.accountId)
    webhookQuery = webhookQuery.eq('instagram_account_id', filter.accountId)
    conversationsQuery = conversationsQuery.eq('instagram_account_id', filter.accountId)
    contactsQuery = contactsQuery.eq('instagram_account_id', filter.accountId)
  }
  if (filter.automationId && filter.automationId !== 'all') {
    executionsQuery = executionsQuery.eq('automation_id', filter.automationId)
    leadsQuery = leadsQuery.eq('automation_id', filter.automationId)
    clicksQuery = clicksQuery.eq('automation_id', filter.automationId)
  }

  const [
    accountsRes,
    automationsRes,
    executionsRes,
    webhooksRes,
    messagesRes,
    conversationsRes,
    leadsRes,
    clicksRes,
    contactsRes,
  ] = await Promise.all([
    accountsQuery,
    automationsQuery,
    executionsQuery,
    webhookQuery,
    messagesQuery,
    conversationsQuery,
    leadsQuery,
    clicksQuery,
    contactsQuery,
  ])

  const executions = executionsRes.data ?? []
  const webhooks = webhooksRes.data ?? []
  const messages = messagesRes.data ?? []
  const clicks = clicksRes.data ?? []
  const contacts = contactsRes.data ?? []

  const commentsProcessed = webhooks.filter(
    (w) => w.event_type === 'comment_created',
  ).length
  const incomingMessages = messages.filter(
    (m) => m.direction === 'inbound',
  ).length
  const privateRepliesSent = messages.filter(
    (m) => m.direction === 'outbound' && m.message_type === 'private_reply',
  ).length
  const dmsSent = messages.filter(
    (m) => m.direction === 'outbound' && m.message_type !== 'comment_reply',
  ).length

  const executionsSucceeded = executions.filter(
    (e) => e.status === 'succeeded',
  ).length
  const executionsFailed = executions.filter(
    (e) => e.status === 'failed',
  ).length

  const clickThroughRate =
    dmsSent > 0 ? Number(((clicks.length / dmsSent) * 100).toFixed(1)) : 0

  const bucketMap = new Map<string, DailySeriesPoint>()
  const totalDays = Math.min(filter.days, 30)
  for (let i = totalDays - 1; i >= 0; i--) {
    const d = new Date(Date.now() - i * 24 * 60 * 60 * 1000)
    const key = d.toISOString().slice(0, 10)
    bucketMap.set(key, {
      date: key,
      executions: 0,
      succeeded: 0,
      failed: 0,
      clicks: 0,
      dms: 0,
      newContacts: 0,
      cumulativeContacts: 0,
    })
  }

  for (const exec of executions) {
    const key = String(exec.created_at).slice(0, 10)
    const pt = bucketMap.get(key)
    if (pt) {
      pt.executions += 1
      if (exec.status === 'succeeded') pt.succeeded += 1
      if (exec.status === 'failed') pt.failed += 1
    }
  }

  for (const click of clicks) {
    const key = String(click.clicked_at).slice(0, 10)
    const pt = bucketMap.get(key)
    if (pt) pt.clicks += 1
  }

  for (const msg of messages) {
    if (msg.direction === 'outbound' && msg.message_type !== 'comment_reply') {
      const key = String(msg.sent_at).slice(0, 10)
      const pt = bucketMap.get(key)
      if (pt) pt.dms += 1
    }
  }

  let contactsBeforeWindow = 0
  let contactsGrowthInWindow = 0
  const sortedDates = Array.from(bucketMap.keys())
  const earliestBucketDate = sortedDates[0] ?? sinceIso.slice(0, 10)

  for (const c of contacts) {
    const dayKey = String(c.first_interaction_at).slice(0, 10)
    const pt = bucketMap.get(dayKey)
    if (pt) {
      pt.newContacts += 1
      contactsGrowthInWindow += 1
    } else if (dayKey < earliestBucketDate) {
      contactsBeforeWindow += 1
    }
  }

  let runningContacts = contactsBeforeWindow
  const series: DailySeriesPoint[] = []
  for (const pt of bucketMap.values()) {
    runningContacts += pt.newContacts
    series.push({
      ...pt,
      cumulativeContacts: runningContacts,
    })
  }

  return {
    connectedAccounts: (accountsRes.data ?? []).length,
    activeAutomations: (automationsRes.data ?? []).length,
    commentsProcessed,
    privateRepliesSent,
    dmsSent,
    incomingMessages,
    conversationsCount: (conversationsRes.data ?? []).length,
    totalContacts: contacts.length,
    contactsGrowthInWindow,
    executionsTotal: executions.length,
    executionsSucceeded,
    executionsFailed,
    leadsCaptured: (leadsRes.data ?? []).length,
    linkClicks: clicks.length,
    clickThroughRate,
    series,
  }
}
