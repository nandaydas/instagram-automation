import {
  evaluateKeywordCondition,
  type MatchMode,
} from './automationMatcher.ts'
import type { getSupabaseAdmin } from './supabaseAdmin.ts'

type AdminClient = ReturnType<typeof getSupabaseAdmin>

export function mapEventTypeToTriggerTypes(
  eventType: string,
  mediaProductType?: string | null,
): string[] {
  switch (eventType) {
    case 'comment_created':
      if (mediaProductType === 'REELS') return ['reel_comment', 'post_comment']
      return ['post_comment', 'reel_comment']
    case 'dm_received':
      return ['dm_keyword', 'dm_received']
    case 'story_reply':
      return ['story_reply']
    case 'story_mention':
      return ['story_mention']
    default:
      return []
  }
}

export interface MatchedAutomationTrigger {
  automation: Record<string, unknown>
  trigger: Record<string, unknown>
}

export async function findMatchingTriggersForEvent(
  admin: AdminClient,
  params: {
    workspaceId: string
    instagramAccountId: string
    eventType: string
    text: string
    mediaId?: string | null
    mediaProductType?: string | null
    postbackPayload?: string | null
    onlyAutomationId?: string | null
  },
): Promise<{
  isOpeningDmCompletion: boolean
  matches: MatchedAutomationTrigger[]
}> {
  const payloadStr = (params.postbackPayload ?? '').trim()
  const isOpeningDmCompletion = payloadStr.startsWith('SF_OPEN:')

  if (isOpeningDmCompletion) {
    const targetAutomationId = payloadStr.slice('SF_OPEN:'.length).trim()
    if (!targetAutomationId) {
      return { isOpeningDmCompletion: true, matches: [] }
    }

    const { data: targetAuto } = await admin
      .from('automations')
      .select('*')
      .eq('id', targetAutomationId)
      .eq('workspace_id', params.workspaceId)
      .eq('instagram_account_id', params.instagramAccountId)
      .eq('status', 'active')
      .maybeSingle()

    if (!targetAuto) {
      return { isOpeningDmCompletion: true, matches: [] }
    }

    const { data: trgRow } = await admin
      .from('automation_triggers')
      .select('*')
      .eq('automation_id', targetAuto.id)
      .limit(1)
      .maybeSingle()

    return {
      isOpeningDmCompletion: true,
      matches: [
        {
          automation: targetAuto as Record<string, unknown>,
          trigger: (trgRow ?? {
            trigger_type: 'opening_dm_postback',
            keywords: [],
          }) as Record<string, unknown>,
        },
      ],
    }
  }

  const candidateTriggers = mapEventTypeToTriggerTypes(
    params.eventType,
    params.mediaProductType,
  )
  if (candidateTriggers.length === 0) {
    return { isOpeningDmCompletion: false, matches: [] }
  }

  let query = admin
    .from('automation_triggers')
    .select('*, automation:automations(*)')
    .eq('instagram_account_id', params.instagramAccountId)
    .eq('is_active', true)
    .in('trigger_type', candidateTriggers)

  if (params.onlyAutomationId) {
    query = query.eq('automation_id', params.onlyAutomationId)
  }

  const { data: triggers } = await query
  const matches: MatchedAutomationTrigger[] = []

  for (const trg of triggers ?? []) {
    const auto = trg.automation as Record<string, unknown> | null
    if (!auto || auto.status !== 'active') continue

    const evalRes = evaluateKeywordCondition(
      params.text,
      {
        matchMode: (trg.match_mode as MatchMode) ?? 'any',
        keywords: (trg.keywords as string[]) ?? [],
        excludedKeywords: (trg.excluded_keywords as string[]) ?? [],
        caseSensitive: Boolean(trg.case_sensitive),
        targetMediaId: trg.target_media_id ? String(trg.target_media_id) : null,
      },
      params.mediaId,
    )

    if (evalRes.matched) {
      matches.push({ automation: auto, trigger: trg })
    }
  }

  return { isOpeningDmCompletion: false, matches }
}
