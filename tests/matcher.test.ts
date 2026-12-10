import { describe, expect, it } from 'vitest'
import {
  buildDefaultWorkflowGraph,
  evaluateKeywordCondition,
  extractSimpleConfigFromWorkflow,
  interpolateTemplate,
  isWithinSevenDayPrivateReplyWindow,
  isWithinTwentyFourHourMessagingWindow,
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

  it('interpolates template placeholders', () => {
    const out = interpolateTemplate(
      'Hi @{{username}}, get {{keyword}} here: {{link}}',
      {
        username: 'maya',
        keyword: 'GUIDE',
        trackedUrl: 'https://sf.io/r/abc',
      },
    )
    expect(out).toBe('Hi @maya, get GUIDE here: https://sf.io/r/abc')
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
