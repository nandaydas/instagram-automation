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

export type LinkDisplayStyle = 'button' | 'text'

export interface BuiltAutomationMessage {
  text: string
  fallbackText: string
  button: { title: string; url: string } | null
}

function applyBasePlaceholders(
  template: string,
  vars: {
    username?: string | null
    displayName?: string | null
    keyword?: string | null
  },
): string {
  return template
    .replaceAll('{{username}}', vars.username ?? 'there')
    .replaceAll('{{name}}', vars.displayName ?? vars.username ?? 'there')
    .replaceAll('{{keyword}}', vars.keyword ?? '')
}

function stripLinkPlaceholder(baseText: string): string {
  return baseText
    .replace(/[ \t]*(?:[:\-–—][ \t]*)?\{\{link\}\}(?=[ \t]*(?:\n|$))/g, '')
    .replace(/[ \t]*\{\{link\}\}[ \t]*/g, ' ')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

function formatTextWithSpacedLink(baseText: string, trackedUrl: string): string {
  if (!trackedUrl) {
    return stripLinkPlaceholder(baseText)
  }

  let formatted = baseText
  if (formatted.includes('{{link}}')) {
    formatted = formatted.replace(/\n?[ \t]*\{\{link\}\}/g, `\n\n${trackedUrl}`)
  } else if (formatted.trim()) {
    formatted = `${formatted.trim()}\n\n${trackedUrl}`
  } else {
    formatted = trackedUrl
  }

  return formatted.replace(/\n{3,}/g, '\n\n').trim()
}

export function buildAutomationMessage(params: {
  template: string
  username?: string | null
  displayName?: string | null
  trackedUrl?: string | null
  keyword?: string | null
  linkStyle?: LinkDisplayStyle
  linkButtonText?: string | null
}): BuiltAutomationMessage {
  const trackedUrl = (params.trackedUrl ?? '').trim()
  const withVars = applyBasePlaceholders(params.template, params)
  const fallbackText = formatTextWithSpacedLink(withVars, trackedUrl)

  if (!trackedUrl) {
    return {
      text: fallbackText,
      fallbackText,
      button: null,
    }
  }

  const style: LinkDisplayStyle = params.linkStyle ?? 'button'
  if (style === 'text') {
    return {
      text: fallbackText,
      fallbackText,
      button: null,
    }
  }

  const buttonText =
    stripLinkPlaceholder(withVars) || 'Tap the button below to open your link:'
  const buttonTitle =
    (params.linkButtonText ?? '').trim().slice(0, 20) || 'Open Link'

  return {
    text: buttonText.slice(0, 640),
    fallbackText,
    button: {
      title: buttonTitle,
      url: trackedUrl,
    },
  }
}

export function pickRandomPublicReply(params: {
  enabled?: boolean
  replies?: string[]
  legacyReply?: string | null
  username?: string | null
  displayName?: string | null
  keyword?: string | null
  randomFn?: () => number
}): string | null {
  if (params.enabled === false) return null

  const pool = (params.replies ?? [])
    .map((s) => s.trim())
    .filter(Boolean)

  if (pool.length === 0 && params.legacyReply?.trim()) {
    pool.push(params.legacyReply.trim())
  }
  if (pool.length === 0) return null

  const rand = Math.min(0.999999, Math.max(0, (params.randomFn ?? Math.random)()))
  const chosen = pool[Math.floor(rand * pool.length)]!
  const formatted = stripLinkPlaceholder(
    applyBasePlaceholders(chosen, {
      username: params.username,
      displayName: params.displayName,
      keyword: params.keyword,
    }),
  )
  return formatted || null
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
  return formatTextWithSpacedLink(
    applyBasePlaceholders(template, vars),
    (vars.trackedUrl ?? '').trim(),
  )
}
