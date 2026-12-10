// Server-side AI Provider Abstraction
// Supports Google Gemini API with safe deterministic fallback when GEMINI_API_KEY is absent.

export interface AiReplyInput {
  userMessage: string
  tone: 'professional' | 'friendly' | 'concise' | 'playful'
  systemInstructions: string
  fallbackMessage: string
  knowledgeEntries: Array<{ title: string; category: string; content: string }>
  conversationHistory: Array<{ direction: 'inbound' | 'outbound'; body: string }>
  model?: string
}

export interface AiReplyResult {
  replyText: string
  provider: 'gemini' | 'fallback'
  model: string
  usedFallback: boolean
}

export interface AiProvider {
  generateReply(input: AiReplyInput): Promise<AiReplyResult>
}

export class FallbackAiProvider implements AiProvider {
  async generateReply(input: AiReplyInput): Promise<AiReplyResult> {
    const query = input.userMessage.toLowerCase()
    const matchedKnowledge = input.knowledgeEntries.find((entry) => {
      const words = entry.title.toLowerCase().split(/\s+/).filter((w) => w.length > 3)
      return words.some((word) => query.includes(word))
    })

    if (matchedKnowledge) {
      return {
        replyText: `${matchedKnowledge.title}: ${matchedKnowledge.content}`.slice(0, 900),
        provider: 'fallback',
        model: 'deterministic-faq-fallback',
        usedFallback: true,
      }
    }

    return {
      replyText: input.fallbackMessage,
      provider: 'fallback',
      model: 'deterministic-fallback',
      usedFallback: true,
    }
  }
}

export class GeminiAiProvider implements AiProvider {
  private readonly apiKey: string

  constructor(apiKey: string) {
    this.apiKey = apiKey
  }

  async generateReply(input: AiReplyInput): Promise<AiReplyResult> {
    const requestedModel =
      input.model ?? Deno.env.get('GEMINI_MODEL') ?? 'gemini-3.5-flash-lite'
    const fallbackModel = Deno.env.get('GEMINI_MODEL') ?? 'gemini-3.5-flash-lite'
    const knowledgeBlock = input.knowledgeEntries.length
      ? input.knowledgeEntries
          .map((k) => `[${k.category.toUpperCase()}] ${k.title}: ${k.content}`)
          .join('\n')
      : 'No business knowledge entries provided.'

    const historyBlock = input.conversationHistory.length
      ? input.conversationHistory
          .map((m) => `${m.direction === 'inbound' ? 'Customer' : 'Brand'}: ${m.body}`)
          .join('\n')
      : 'No prior messages.'

    const systemPrompt = [
      'You are an Instagram DM assistant for a business using SocialFlow.',
      `Tone: ${input.tone}.`,
      'Keep replies concise (under 600 characters), helpful, and accurate to the business knowledge below.',
      'Never invent prices, policies, or URLs not present in the business knowledge.',
      input.systemInstructions ? `Custom Instructions: ${input.systemInstructions}` : '',
      `Business Knowledge:\n${knowledgeBlock}`,
    ]
      .filter(Boolean)
      .join('\n\n')

    const callModel = async (targetModel: string) => {
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
        targetModel,
      )}:generateContent`

      return fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': this.apiKey,
        },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemPrompt }] },
          contents: [
            {
              role: 'user',
              parts: [
                {
                  text: `Recent conversation:\n${historyBlock}\n\nLatest customer message:\n${input.userMessage}`,
                },
              ],
            },
          ],
          generationConfig: {
            temperature: 0.4,
            maxOutputTokens: 300,
          },
        }),
      })
    }

    let activeModel = requestedModel
    let res = await callModel(activeModel)
    if (res.status === 404 && activeModel !== fallbackModel) {
      activeModel = fallbackModel
      res = await callModel(activeModel)
    }

    if (!res.ok) {
      throw new Error(`Gemini API HTTP ${res.status}`)
    }

    const data = await res.json()
    const text =
      data?.candidates?.[0]?.content?.parts
        ?.map((p: { text?: string }) => p.text ?? '')
        .join('')
        .trim() ?? ''

    if (!text) {
      return new FallbackAiProvider().generateReply(input)
    }

    return {
      replyText: text.slice(0, 950),
      provider: 'gemini',
      model: activeModel,
      usedFallback: false,
    }
  }
}

export function createAiProvider(): AiProvider {
  const geminiKey = Deno.env.get('GEMINI_API_KEY')?.trim()
  if (!geminiKey) {
    return new FallbackAiProvider()
  }
  return new GeminiAiProvider(geminiKey)
}
