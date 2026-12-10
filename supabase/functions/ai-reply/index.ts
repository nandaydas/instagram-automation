import { createAiProvider } from '../_shared/aiProvider.ts'
import { corsHeaders, errorResponse, jsonResponse } from '../_shared/cors.ts'
import {
  getSupabaseAdmin,
  requireAuthenticatedUser,
  requireWorkspaceRole,
} from '../_shared/supabaseAdmin.ts'

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  try {
    const { userId } = await requireAuthenticatedUser(req)
    const admin = getSupabaseAdmin()
    const body = (await req.json()) as Record<string, unknown>

    const workspaceId = String(body.workspaceId ?? '')
    const userMessage = String(body.userMessage ?? '').trim()
    const conversationId = body.conversationId ? String(body.conversationId) : null

    if (!workspaceId || !userMessage) {
      return errorResponse('workspaceId and userMessage are required', 400)
    }

    await requireWorkspaceRole(admin, workspaceId, userId, [
      'owner',
      'admin',
      'editor',
      'viewer',
    ])

    const [{ data: settings }, { data: knowledge }] = await Promise.all([
      admin
        .from('ai_settings')
        .select('*')
        .eq('workspace_id', workspaceId)
        .maybeSingle(),
      admin
        .from('ai_knowledge')
        .select('title, category, content')
        .eq('workspace_id', workspaceId)
        .eq('is_active', true),
    ])

    let conversationHistory: Array<{
      direction: 'inbound' | 'outbound'
      body: string
    }> = []

    if (conversationId) {
      const limit = Number(settings?.max_context_messages ?? 6)
      const { data: msgs } = await admin
        .from('conversation_messages')
        .select('direction, body')
        .eq('conversation_id', conversationId)
        .eq('workspace_id', workspaceId)
        .order('sent_at', { ascending: false })
        .limit(limit)

      conversationHistory = (msgs ?? [])
        .reverse()
        .map((m) => ({
          direction: m.direction as 'inbound' | 'outbound',
          body: String(m.body ?? ''),
        }))
    }

    const provider = createAiProvider()
    const result = await provider.generateReply({
      userMessage,
      tone: settings?.tone ?? 'friendly',
      systemInstructions: settings?.system_instructions ?? '',
      fallbackMessage:
        settings?.fallback_message ??
        'Thanks for reaching out! A team member will get back to you shortly.',
      knowledgeEntries: knowledge ?? [],
      conversationHistory,
      model: settings?.model,
    })

    return jsonResponse({
      ...result,
      aiConfigured: Boolean(Deno.env.get('GEMINI_API_KEY')?.trim()),
    })
  } catch (err) {
    const message = err instanceof Error ? err.message : 'AI reply failed'
    const status = message.includes('Forbidden')
      ? 403
      : message.includes('authorization') || message.includes('session')
        ? 401
        : 400
    return errorResponse(message, status)
  }
})
