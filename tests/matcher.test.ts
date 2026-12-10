import { describe, expect, it } from 'vitest'
import {
  buildAutomationMessage,
  buildDefaultWorkflowGraph,
  evaluateKeywordCondition,
  extractSimpleConfigFromWorkflow,
  interpolateTemplate,
  isWithinSevenDayPrivateReplyWindow,
  isWithinTwentyFourHourMessagingWindow,
  pickRandomPublicReply,
  validateWorkflowGraph,
} from '@/modules/automations/matcher'

describe('Automation Keyword & Eligibility Engine', () => {
  it('matches case-insensitive any keyword', () => {
    const res = evaluateKeywordCondition('Hey, please send me the guide!', {
      matchMode: 'any',
      keywords: ['GUIDE', 'TEMPLATE'],
      caseSensitive: false,
    })
    expect(res.matched).toBe(true)
  })

  it('rejects when excluded keyword is present', () => {
    const res = evaluateKeywordCondition('guide spam link', {
      matchMode: 'any',
      keywords: ['guide'],
      excludedKeywords: ['spam'],
    })
    expect(res.matched).toBe(false)
    expect(res.reason).toContain('excluded_keyword')
  })

  it('requires all keywords when matchMode is all', () => {
    expect(
      evaluateKeywordCondition('I want the free guide', {
        matchMode: 'all',
        keywords: ['free', 'guide'],
      }).matched,
    ).toBe(true)

    expect(
      evaluateKeywordCondition('I want the guide', {
        matchMode: 'all',
        keywords: ['free', 'guide'],
      }).matched,
    ).toBe(false)
  })

  it('enforces exact match mode and case sensitivity', () => {
    expect(
      evaluateKeywordCondition('GUIDE', {
        matchMode: 'exact',
        keywords: ['GUIDE'],
        caseSensitive: true,
      }).matched,
    ).toBe(true)

    expect(
      evaluateKeywordCondition('guide', {
        matchMode: 'exact',
        keywords: ['GUIDE'],
        caseSensitive: true,
      }).matched,
    ).toBe(false)
  })

  it('respects targetMediaId scoping', () => {
    expect(
      evaluateKeywordCondition(
        'GUIDE',
        { matchMode: 'any', keywords: ['GUIDE'], targetMediaId: 'media_1' },
        'media_2',
      ).matched,
    ).toBe(false)
  })

  it('checks Meta 7-day private reply window and 24-hour DM window', () => {
    const now = new Date('2026-12-08T12:00:00Z')
    expect(
      isWithinSevenDayPrivateReplyWindow('2026-12-05T12:00:00Z', now),
    ).toBe(true)
    expect(
      isWithinSevenDayPrivateReplyWindow('2026-11-29T12:00:00Z', now),
    ).toBe(false)

    expect(
      isWithinTwentyFourHourMessagingWindow('2026-12-09T11:00:00Z', now),
    ).toBe(true)
    expect(
      isWithinTwentyFourHourMessagingWindow('2026-12-08T11:00:00Z', now),
    ).toBe(false)
  })

  it('interpolates template placeholders with spaced link formatting', () => {
    const out = interpolateTemplate(
      'Hi @{{username}}, get {{keyword}} here: {{link}}',
      {
        username: 'maya',
        keyword: 'GUIDE',
        trackedUrl: 'https://sf.io/r/abc',
      },
    )
    expect(out).toBe('Hi @maya, get GUIDE here:\n\nhttps://sf.io/r/abc')
  })

  it('builds button template payloads cleanly without raw inline URLs', () => {
    const built = buildAutomationMessage({
      template: 'Hey @{{username}}! Here is the free guide you asked for: {{link}}',
      username: 'sa836g',
      trackedUrl: 'https://sf.io/r/wsxhyhg',
      linkStyle: 'button',
      linkButtonText: 'Get Free Guide (Extra Long Label)',
    })
    expect(built.text).toBe('Hey @sa836g! Here is the free guide you asked for')
    expect(built.button).toEqual({
      title: 'Get Free Guide (Extr',
      url: 'https://sf.io/r/wsxhyhg',
    })
    expect(built.fallbackText).toBe(
      'Hey @sa836g! Here is the free guide you asked for:\n\nhttps://sf.io/r/wsxhyhg',
    )
  })

  it('appends spaced tracked URL in text mode even when {{link}} placeholder is omitted', () => {
    const built = buildAutomationMessage({
      template: 'Hey @{{username}}! Grab your copy below',
      username: 'sa836g',
      trackedUrl: 'https://sf.io/r/wsxhyhg',
      linkStyle: 'text',
    })
    expect(built.button).toBeNull()
    expect(built.text).toBe(
      'Hey @sa836g! Grab your copy below\n\nhttps://sf.io/r/wsxhyhg',
    )
  })

  it('picks a random public comment reply with username interpolation and honors enabled toggle', () => {
    const replies = [
      'Just sent it to your DMs @{{username}} ✨',
      'Sent you a message — check your DMs!',
      'Nice! Check your DMs ✨',
    ]
    expect(
      pickRandomPublicReply({
        enabled: true,
        replies,
        username: 'sa836g',
        randomFn: () => 0,
      }),
    ).toBe('Just sent it to your DMs @sa836g ✨')

    expect(
      pickRandomPublicReply({
        enabled: true,
        replies,
        username: 'sa836g',
        randomFn: () => 0.7,
      }),
    ).toBe('Nice! Check your DMs ✨')

    expect(
      pickRandomPublicReply({
        enabled: false,
        replies,
        username: 'sa836g',
      }),
    ).toBeNull()
  })
})

describe('Workflow Graph Builder Validation & Compilation', () => {
  it('validates default workflow graph with zero errors', () => {
    const graph = buildDefaultWorkflowGraph('reel_comment', {
      keywords: ['GUIDE'],
      excludedKeywords: [],
      matchMode: 'any',
      caseSensitive: false,
      privateReplyText: 'Here is your guide!',
    })
    expect(validateWorkflowGraph(graph.nodes, graph.edges)).toEqual([])

    const extracted = extractSimpleConfigFromWorkflow(graph.nodes, {
      keywords: [],
      excludedKeywords: [],
      matchMode: 'any',
      caseSensitive: false,
      privateReplyText: '',
    })
    expect(extracted.triggerType).toBe('reel_comment')
    expect(extracted.config.keywords).toEqual(['GUIDE'])
    expect(extracted.config.privateReplyText).toBe('Here is your guide!')
  })

  it('catches disconnected nodes and missing trigger', () => {
    const errors = validateWorkflowGraph([], [])
    expect(errors.length).toBeGreaterThanOrEqual(2)
  })
})
