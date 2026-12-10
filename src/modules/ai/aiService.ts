import { extractEdgeFunctionError } from '@/lib/edgeFunctionError'
import { supabase } from '@/lib/supabase'
import type { AiKnowledgeItem, AiSettings } from '@/types/domain'

export async function getAiSettings(workspaceId: string): Promise<AiSettings | null> {
  const { data, error } = await supabase
    .from('ai_settings')
    .select('*')
    .eq('workspace_id', workspaceId)
    .maybeSingle()

  if (error) throw error
  return data as AiSettings | null
}

export async function saveAiSettings(params: {
  workspaceId: string
  userId: string
  enabled: boolean
  model: string
  tone: AiSettings['tone']
  systemInstructions: string
  fallbackMessage: string
  maxContextMessages: number
}): Promise<AiSettings> {
  const { data, error } = await supabase
    .from('ai_settings')
    .upsert(
      {
        workspace_id: params.workspaceId,
        enabled: params.enabled,
        provider: 'gemini',
        model: params.model,
        tone: params.tone,
        system_instructions: params.systemInstructions,
        fallback_message: params.fallbackMessage,
        max_context_messages: params.maxContextMessages,
        updated_by: params.userId,
      },
      { onConflict: 'workspace_id' },
    )
    .select('*')
    .single()

  if (error) throw error
  return data as AiSettings
}

export async function listAiKnowledge(
  workspaceId: string,
): Promise<AiKnowledgeItem[]> {
  const { data, error } = await supabase
    .from('ai_knowledge')
    .select('*')
    .eq('workspace_id', workspaceId)
    .order('updated_at', { ascending: false })

  if (error) throw error
  return (data ?? []) as AiKnowledgeItem[]
}

export async function upsertAiKnowledgeItem(params: {
  id?: string
  workspaceId: string
  title: string
  category: AiKnowledgeItem['category']
  content: string
  isActive: boolean
}): Promise<AiKnowledgeItem> {
  if (params.id) {
    const { data, error } = await supabase
      .from('ai_knowledge')
      .update({
        title: params.title.trim(),
        category: params.category,
        content: params.content.trim(),
        is_active: params.isActive,
      })
      .eq('id', params.id)
      .select('*')
      .single()
    if (error) throw error
    return data as AiKnowledgeItem
  }

  const { data, error } = await supabase
    .from('ai_knowledge')
    .insert({
      workspace_id: params.workspaceId,
      title: params.title.trim(),
      category: params.category,
      content: params.content.trim(),
      is_active: params.isActive,
    })
    .select('*')
    .single()
  if (error) throw error
  return data as AiKnowledgeItem
}

export async function deleteAiKnowledgeItem(id: string): Promise<void> {
  const { error } = await supabase.from('ai_knowledge').delete().eq('id', id)
  if (error) throw error
}

export async function generateAiTestReply(params: {
  workspaceId: string
  userMessage: string
  conversationId?: string
}): Promise<{
  replyText: string
  provider: 'gemini' | 'fallback'
  model: string
  usedFallback: boolean
  aiConfigured: boolean
}> {
  const { data, error } = await supabase.functions.invoke('ai-reply', {
    body: params,
  })
  if (error) {
    throw new Error(await extractEdgeFunctionError(error, 'AI preview failed'))
  }
  if (data && typeof data === 'object' && 'error' in data) {
    throw new Error(String((data as { error: string }).error))
  }
  return data as {
    replyText: string
    provider: 'gemini' | 'fallback'
    model: string
    usedFallback: boolean
    aiConfigured: boolean
  }
}
