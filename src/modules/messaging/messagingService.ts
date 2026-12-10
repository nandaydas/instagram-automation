import { extractEdgeFunctionError } from '@/lib/edgeFunctionError'
import { supabase } from '@/lib/supabase'
import type { Conversation, ConversationMessage } from '@/types/domain'

export async function listConversations(
  workspaceId: string,
): Promise<Conversation[]> {
  const { data, error } = await supabase
    .from('conversations')
    .select(
      '*, contact:contacts(*), instagram_account:instagram_accounts(id, username)',
    )
    .eq('workspace_id', workspaceId)
    .order('last_message_at', { ascending: false })

  if (error) throw error
  return (data ?? []) as Conversation[]
}

export async function listConversationMessages(
  conversationId: string,
): Promise<ConversationMessage[]> {
  const { data, error } = await supabase
    .from('conversation_messages')
    .select('*')
    .eq('conversation_id', conversationId)
    .order('sent_at', { ascending: true })

  if (error) throw error
  return (data ?? []) as ConversationMessage[]
}

export async function markConversationRead(
  conversationId: string,
): Promise<void> {
  const { error } = await supabase
    .from('conversations')
    .update({ unread_count: 0 })
    .eq('id', conversationId)
  if (error) throw error
}

export async function updateConversationStatus(
  conversationId: string,
  status: Conversation['status'],
): Promise<void> {
  const { error } = await supabase
    .from('conversations')
    .update({ status })
    .eq('id', conversationId)
  if (error) throw error
}

export async function sendManualReply(params: {
  workspaceId: string
  conversationId: string
  text: string
}): Promise<ConversationMessage> {
  const { data, error } = await supabase.functions.invoke('instagram-oauth', {
    body: {
      action: 'send_dm',
      workspaceId: params.workspaceId,
      conversationId: params.conversationId,
      text: params.text.trim(),
    },
  })

  if (error) {
    throw new Error(await extractEdgeFunctionError(error, 'Failed to send reply'))
  }
  if (data && typeof data === 'object' && 'error' in data) {
    throw new Error(String((data as { error: string }).error))
  }
  return (data as { message: ConversationMessage }).message
}
