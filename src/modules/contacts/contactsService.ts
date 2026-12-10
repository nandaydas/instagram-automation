import { supabase } from '@/lib/supabase'
import type { Contact, Lead, Tag } from '@/types/domain'

export async function listContacts(workspaceId: string): Promise<Contact[]> {
  const { data, error } = await supabase
    .from('contacts')
    .select(
      '*, source_automation:automations(id, name), contact_tags(tag:tags(*))',
    )
    .eq('workspace_id', workspaceId)
    .order('last_interaction_at', { ascending: false })

  if (error) throw error
  return (data ?? []).map((row) => {
    const rawTags = Array.isArray(row.contact_tags) ? row.contact_tags : []
    const tags = rawTags
      .map((ct: { tag?: Tag | null }) => ct.tag)
      .filter((t: Tag | null | undefined): t is Tag => Boolean(t))
    return {
      ...row,
      tags,
    } as Contact
  })
}

export async function updateContact(
  contactId: string,
  updates: Partial<Pick<Contact, 'email' | 'phone' | 'display_name' | 'notes' | 'custom_fields'>>,
): Promise<Contact> {
  const { data, error } = await supabase
    .from('contacts')
    .update(updates)
    .eq('id', contactId)
    .select('*')
    .single()

  if (error) throw error
  return data as Contact
}

export async function listTags(workspaceId: string): Promise<Tag[]> {
  const { data, error } = await supabase
    .from('tags')
    .select('*')
    .eq('workspace_id', workspaceId)
    .order('name', { ascending: true })

  if (error) throw error
  return (data ?? []) as Tag[]
}

export async function createTag(params: {
  workspaceId: string
  name: string
  color?: string
}): Promise<Tag> {
  const { data, error } = await supabase
    .from('tags')
    .upsert(
      {
        workspace_id: params.workspaceId,
        name: params.name.trim(),
        color: params.color ?? '#6366f1',
      },
      { onConflict: 'workspace_id,name' },
    )
    .select('*')
    .single()

  if (error) throw error
  return data as Tag
}

export async function assignTagToContact(params: {
  workspaceId: string
  contactId: string
  tagId: string
}): Promise<void> {
  const { error } = await supabase
    .from('contact_tags')
    .upsert(
      {
        workspace_id: params.workspaceId,
        contact_id: params.contactId,
        tag_id: params.tagId,
      },
      { onConflict: 'contact_id,tag_id' },
    )
  if (error) throw error
}

export async function removeTagFromContact(params: {
  contactId: string
  tagId: string
}): Promise<void> {
  const { error } = await supabase
    .from('contact_tags')
    .delete()
    .eq('contact_id', params.contactId)
    .eq('tag_id', params.tagId)
  if (error) throw error
}

export async function listLeads(workspaceId: string): Promise<Lead[]> {
  const { data, error } = await supabase
    .from('leads')
    .select('*')
    .eq('workspace_id', workspaceId)
    .order('captured_at', { ascending: false })

  if (error) throw error
  return (data ?? []) as Lead[]
}

function escapeCsvCell(value: unknown): string {
  const str = String(value ?? '')
  if (/[",\n\r]/.test(str)) {
    return `"${str.replaceAll('"', '""')}"`
  }
  return str
}

export function serializeContactsToCsv(contacts: Contact[]): string {
  const headers = [
    'ID',
    'IG User ID',
    'Username',
    'Display Name',
    'Email',
    'Phone',
    'Tags',
    'Source Automation',
    'First Interaction',
    'Last Interaction',
    'Notes',
  ]
  const rows = contacts.map((c) => [
    c.id,
    c.ig_user_id,
    c.username ?? '',
    c.display_name ?? '',
    c.email ?? '',
    c.phone ?? '',
    (c.tags ?? []).map((t) => t.name).join('; '),
    c.source_automation?.name ?? '',
    c.first_interaction_at,
    c.last_interaction_at,
    c.notes,
  ])

  return [headers, ...rows]
    .map((line) => line.map(escapeCsvCell).join(','))
    .join('\n')
}
