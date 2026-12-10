export type MatchMode = 'any' | 'all' | 'exact' | 'contains'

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

  const haystack = condition.caseSensitive ? text.trim() : text.trim().toLowerCase()
  const normalize = (kw: string) =>
    condition.caseSensitive ? kw.trim() : kw.trim().toLowerCase()

  const excluded = (condition.excludedKeywords ?? []).map(normalize).filter(Boolean)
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
      return { matched: ok, reason: ok ? 'all_keywords_matched' : 'missing_required_keyword' }
    }
    case 'contains':
    case 'any':
    default: {
      const ok = keywords.some((kw) => haystack.includes(kw))
      return { matched: ok, reason: ok ? 'keyword_matched' : 'no_keyword_matched' }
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
