import type {
  MatchMode,
  SimpleAutomationConfig,
  TriggerType,
  WorkflowEdgeDTO,
  WorkflowNodeDTO,
} from '@/types/domain'

export interface KeywordCondition {
  matchMode: MatchMode
  keywords: string[]
  excludedKeywords?: string[]
  caseSensitive?: boolean
  targetMediaId?: string | null
}

export function evaluateKeywordCondition(
  text: string,
  condition: KeywordCondition,
  mediaId?: string | null,
): { matched: boolean; reason: string } {
  if (condition.targetMediaId && mediaId && condition.targetMediaId !== mediaId) {
    return { matched: false, reason: 'media_id_mismatch' }
  }

  const haystack = condition.caseSensitive
    ? text.trim()
    : text.trim().toLowerCase()
  const normalize = (kw: string) =>
    condition.caseSensitive ? kw.trim() : kw.trim().toLowerCase()

  const excluded = (condition.excludedKeywords ?? [])
    .map(normalize)
    .filter(Boolean)
  for (const ex of excluded) {
    if (haystack.includes(ex)) {
      return { matched: false, reason: `excluded_keyword:${ex}` }
    }
  }

  const keywords = condition.keywords.map(normalize).filter(Boolean)
  if (keywords.length === 0) {
    return { matched: true, reason: 'no_keywords_wildcard' }
  }

  switch (condition.matchMode) {
    case 'exact': {
      const ok = keywords.some((kw) => haystack === kw)
      return { matched: ok, reason: ok ? 'exact_match' : 'exact_no_match' }
    }
    case 'all': {
      const ok = keywords.every((kw) => haystack.includes(kw))
      return {
        matched: ok,
        reason: ok ? 'all_keywords_matched' : 'missing_required_keyword',
      }
    }
    case 'contains':
    case 'any':
    default: {
      const ok = keywords.some((kw) => haystack.includes(kw))
      return {
        matched: ok,
        reason: ok ? 'keyword_matched' : 'no_keyword_matched',
      }
    }
  }
}

export function isWithinSevenDayPrivateReplyWindow(
  commentCreatedAtIso: string,
  now = new Date(),
): boolean {
  const createdMs = new Date(commentCreatedAtIso).getTime()
  if (Number.isNaN(createdMs)) return false
  const sevenDaysMs = 7 * 24 * 60 * 60 * 1000
  return now.getTime() - createdMs <= sevenDaysMs
}

export function isWithinTwentyFourHourMessagingWindow(
  windowExpiresAtIso: string | null | undefined,
  now = new Date(),
): boolean {
  if (!windowExpiresAtIso) return false
  const expiresMs = new Date(windowExpiresAtIso).getTime()
  if (Number.isNaN(expiresMs)) return false
  return expiresMs > now.getTime()
}

export function interpolateTemplate(
  template: string,
  vars: {
    username?: string | null
    displayName?: string | null
    trackedUrl?: string | null
    keyword?: string | null
  },
): string {
  return template
    .replaceAll('{{username}}', vars.username ?? 'there')
    .replaceAll('{{name}}', vars.displayName ?? vars.username ?? 'there')
    .replaceAll('{{link}}', vars.trackedUrl ?? '')
    .replaceAll('{{keyword}}', vars.keyword ?? '')
    .trim()
}

export function validateWorkflowGraph(
  nodes: WorkflowNodeDTO[],
  edges: WorkflowEdgeDTO[],
): string[] {
  const errors: string[] = []
  const triggerNodes = nodes.filter((n) => n.data.nodeType === 'trigger')

  if (triggerNodes.length === 0) {
    errors.push('Workflow must include at least one Trigger node.')
  }
  if (triggerNodes.length > 1) {
    errors.push('Workflow can only have one Trigger node.')
  }

  const actionNodes = nodes.filter((n) =>
    ['private_reply', 'send_dm', 'ai_response'].includes(n.data.nodeType),
  )
  if (actionNodes.length === 0) {
    errors.push(
      'Workflow must include at least one reply action (Private Reply, Send DM, or AI Response).',
    )
  }

  for (const node of nodes) {
    if (
      (node.data.nodeType === 'private_reply' || node.data.nodeType === 'send_dm') &&
      !String(node.data.config.message ?? '').trim()
    ) {
      errors.push(`Node "${node.data.label}" requires a message body.`)
    }
  }

  if (triggerNodes[0]) {
    const outgoing = edges.filter((e) => e.source === triggerNodes[0]!.id)
    if (outgoing.length === 0) {
      errors.push('Trigger node must connect to at least one downstream node.')
    }
  }

  // Reachability BFS from trigger
  if (triggerNodes[0]) {
    const visited = new Set<string>([triggerNodes[0].id])
    const queue = [triggerNodes[0].id]
    while (queue.length > 0) {
      const current = queue.shift()!
      for (const edge of edges) {
        if (edge.source === current && !visited.has(edge.target)) {
          visited.add(edge.target)
          queue.push(edge.target)
        }
      }
    }
    const unreachable = nodes.filter((n) => !visited.has(n.id))
    if (unreachable.length > 0) {
      errors.push(
        `${unreachable.length} node(s) are disconnected from the Trigger flow.`,
      )
    }
  }

  return errors
}

export function buildDefaultWorkflowGraph(
  triggerType: TriggerType,
  config: SimpleAutomationConfig,
): { nodes: WorkflowNodeDTO[]; edges: WorkflowEdgeDTO[] } {
  const nodes: WorkflowNodeDTO[] = [
    {
      id: 'node-trigger',
      type: 'trigger',
      position: { x: 80, y: 140 },
      data: {
        label: 'Instagram Trigger',
        nodeType: 'trigger',
        config: {
          triggerType,
          targetMediaId: config.targetMediaId ?? '',
        },
      },
    },
    {
      id: 'node-condition',
      type: 'condition',
      position: { x: 350, y: 140 },
      data: {
        label: 'Keyword Condition',
        nodeType: 'condition',
        config: {
          matchMode: config.matchMode,
          keywords: config.keywords.join(', '),
          excludedKeywords: config.excludedKeywords.join(', '),
          caseSensitive: config.caseSensitive,
        },
      },
    },
    {
      id: 'node-reply',
      type: triggerType.includes('comment') ? 'private_reply' : 'send_dm',
      position: { x: 640, y: 140 },
      data: {
        label: triggerType.includes('comment') ? 'Private Comment Reply' : 'Send DM',
        nodeType: triggerType.includes('comment') ? 'private_reply' : 'send_dm',
        config: {
          message: config.privateReplyText,
          trackedUrl: config.trackedUrl ?? '',
        },
      },
    },
    {
      id: 'node-end',
      type: 'end',
      position: { x: 930, y: 140 },
      data: {
        label: 'End Workflow',
        nodeType: 'end',
        config: {},
      },
    },
  ]

  const edges: WorkflowEdgeDTO[] = [
    { id: 'e-1', source: 'node-trigger', target: 'node-condition' },
    { id: 'e-2', source: 'node-condition', target: 'node-reply', label: 'Match' },
    { id: 'e-3', source: 'node-reply', target: 'node-end' },
  ]

  return { nodes, edges }
}

export function extractSimpleConfigFromWorkflow(
  nodes: WorkflowNodeDTO[],
  fallback: SimpleAutomationConfig,
): { triggerType?: TriggerType; config: SimpleAutomationConfig } {
  const triggerNode = nodes.find((n) => n.data.nodeType === 'trigger')
  const conditionNode = nodes.find((n) => n.data.nodeType === 'condition')
  const replyNode = nodes.find(
    (n) => n.data.nodeType === 'private_reply' || n.data.nodeType === 'send_dm',
  )
  const aiNode = nodes.find((n) => n.data.nodeType === 'ai_response')
  const leadNode = nodes.find((n) => n.data.nodeType === 'capture_lead')
  const tagNodes = nodes.filter((n) => n.data.nodeType === 'add_tag')

  const parseCsv = (val: unknown): string[] =>
    String(val ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)

  return {
    triggerType: triggerNode?.data.config.triggerType as TriggerType | undefined,
    config: {
      ...fallback,
      targetMediaId: triggerNode?.data.config.targetMediaId
        ? String(triggerNode.data.config.targetMediaId)
        : fallback.targetMediaId,
      matchMode: (conditionNode?.data.config.matchMode as MatchMode) ?? fallback.matchMode,
      keywords: conditionNode
        ? parseCsv(conditionNode.data.config.keywords)
        : fallback.keywords,
      excludedKeywords: conditionNode
        ? parseCsv(conditionNode.data.config.excludedKeywords)
        : fallback.excludedKeywords,
      caseSensitive: conditionNode
        ? Boolean(conditionNode.data.config.caseSensitive)
        : fallback.caseSensitive,
      privateReplyText: replyNode
        ? String(replyNode.data.config.message ?? '')
        : fallback.privateReplyText,
      trackedUrl: replyNode?.data.config.trackedUrl
        ? String(replyNode.data.config.trackedUrl)
        : fallback.trackedUrl,
      useAiReply: Boolean(aiNode),
      captureLead: Boolean(leadNode),
      tagNames: tagNodes
        .map((t) => String(t.data.config.tagName ?? '').trim())
        .filter(Boolean),
    },
  }
}
