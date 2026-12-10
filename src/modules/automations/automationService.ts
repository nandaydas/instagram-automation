import { supabase } from '@/lib/supabase'
import { generateShortCode } from '@/lib/utils'
import type {
  Automation,
  AutomationExecution,
  AutomationStatus,
  AutomationVersion,
  SimpleAutomationConfig,
  TrackedLink,
  TriggerType,
  WorkflowEdgeDTO,
  WorkflowNodeDTO,
} from '@/types/domain'
import {
  buildDefaultWorkflowGraph,
  extractSimpleConfigFromWorkflow,
  validateWorkflowGraph,
} from './matcher'

export interface SaveAutomationInput {
  workspaceId: string
  instagramAccountId: string
  name: string
  description?: string
  triggerType: TriggerType
  status: AutomationStatus
  simpleConfig: SimpleAutomationConfig
  createdBy?: string
}

export async function listAutomations(workspaceId: string): Promise<Automation[]> {
  const { data, error } = await supabase
    .from('automations')
    .select(
      '*, instagram_account:instagram_accounts(id, username, profile_picture_url)',
    )
    .eq('workspace_id', workspaceId)
    .order('updated_at', { ascending: false })

  if (error) throw error
  return (data ?? []) as Automation[]
}

export async function getAutomation(automationId: string): Promise<Automation | null> {
  const { data, error } = await supabase
    .from('automations')
    .select(
      '*, instagram_account:instagram_accounts(id, username, profile_picture_url)',
    )
    .eq('id', automationId)
    .maybeSingle()

  if (error) throw error
  return data as Automation | null
}

async function syncAutomationTrigger(
  automation: Automation,
): Promise<void> {
  const cfg = automation.simple_config
  const { error } = await supabase.from('automation_triggers').upsert(
    {
      automation_id: automation.id,
      workspace_id: automation.workspace_id,
      instagram_account_id: automation.instagram_account_id,
      trigger_type: automation.trigger_type,
      match_mode: cfg.matchMode ?? 'any',
      keywords: cfg.keywords ?? [],
      excluded_keywords: cfg.excludedKeywords ?? [],
      case_sensitive: Boolean(cfg.caseSensitive),
      target_media_id: cfg.targetMediaId || null,
      is_active: automation.status === 'active',
    },
    { onConflict: 'automation_id' },
  )
  if (error) throw error
}

async function ensureTrackedLink(params: {
  workspaceId: string
  automationId: string
  destinationUrl?: string
  title: string
}): Promise<{ id: string; short_code: string } | null> {
  const url = params.destinationUrl?.trim()
  if (!url || !/^https?:\/\//i.test(url)) return null

  const { data: existing } = await supabase
    .from('tracked_links')
    .select('id, short_code, destination_url')
    .eq('automation_id', params.automationId)
    .eq('is_active', true)
    .maybeSingle()

  if (existing && existing.destination_url === url) {
    return { id: existing.id as string, short_code: existing.short_code as string }
  }

  if (existing) {
    const { data: updated, error } = await supabase
      .from('tracked_links')
      .update({ destination_url: url, title: params.title })
      .eq('id', existing.id)
      .select('id, short_code')
      .single()
    if (error) throw error
    return updated as { id: string; short_code: string }
  }

  const { data: created, error } = await supabase
    .from('tracked_links')
    .insert({
      workspace_id: params.workspaceId,
      automation_id: params.automationId,
      short_code: generateShortCode(7),
      destination_url: url,
      title: params.title,
    })
    .select('id, short_code')
    .single()

  if (error) throw error
  return created as { id: string; short_code: string }
}

export async function createAutomation(
  input: SaveAutomationInput,
): Promise<Automation> {
  const { data: created, error } = await supabase
    .from('automations')
    .insert({
      workspace_id: input.workspaceId,
      instagram_account_id: input.instagramAccountId,
      name: input.name.trim(),
      description: input.description?.trim() ?? '',
      status: input.status,
      trigger_type: input.triggerType,
      simple_config: input.simpleConfig,
      created_by: input.createdBy ?? null,
    })
    .select('*')
    .single()

  if (error || !created) throw error ?? new Error('Failed to create automation')
  let automation = created as Automation

  const tracked = await ensureTrackedLink({
    workspaceId: input.workspaceId,
    automationId: automation.id,
    destinationUrl: input.simpleConfig.trackedUrl,
    title: automation.name,
  })

  if (tracked) {
    const nextConfig: SimpleAutomationConfig = {
      ...input.simpleConfig,
      trackedLinkId: tracked.id,
      trackedShortCode: tracked.short_code,
    }
    const { data: updated } = await supabase
      .from('automations')
      .update({ simple_config: nextConfig })
      .eq('id', automation.id)
      .select('*')
      .single()
    if (updated) automation = updated as Automation
  }

  await syncAutomationTrigger(automation)

  // Create initial workflow version v1
  const graph = buildDefaultWorkflowGraph(automation.trigger_type, automation.simple_config)
  const { data: version } = await supabase
    .from('automation_versions')
    .insert({
      automation_id: automation.id,
      workspace_id: automation.workspace_id,
      version_number: 1,
      status: automation.status === 'active' ? 'published' : 'draft',
      nodes: graph.nodes,
      edges: graph.edges,
      created_by: input.createdBy ?? null,
      published_at: automation.status === 'active' ? new Date().toISOString() : null,
    })
    .select('id')
    .single()

  if (version && automation.status === 'active') {
    await supabase
      .from('automations')
      .update({ published_version_id: version.id })
      .eq('id', automation.id)
  }

  return automation
}

export async function updateAutomation(
  automationId: string,
  updates: Partial<{
    name: string
    description: string
    instagramAccountId: string
    triggerType: TriggerType
    status: AutomationStatus
    simpleConfig: SimpleAutomationConfig
  }>,
): Promise<Automation> {
  const existing = await getAutomation(automationId)
  if (!existing) throw new Error('Automation not found')

  let nextConfig = updates.simpleConfig ?? existing.simple_config
  if (updates.simpleConfig?.trackedUrl !== undefined) {
    const tracked = await ensureTrackedLink({
      workspaceId: existing.workspace_id,
      automationId: existing.id,
      destinationUrl: updates.simpleConfig.trackedUrl,
      title: updates.name ?? existing.name,
    })
    if (tracked) {
      nextConfig = {
        ...nextConfig,
        trackedLinkId: tracked.id,
        trackedShortCode: tracked.short_code,
      }
    }
  }

  const { data, error } = await supabase
    .from('automations')
    .update({
      ...(updates.name !== undefined ? { name: updates.name.trim() } : {}),
      ...(updates.description !== undefined
        ? { description: updates.description.trim() }
        : {}),
      ...(updates.instagramAccountId !== undefined
        ? { instagram_account_id: updates.instagramAccountId }
        : {}),
      ...(updates.triggerType !== undefined
        ? { trigger_type: updates.triggerType }
        : {}),
      ...(updates.status !== undefined ? { status: updates.status } : {}),
      simple_config: nextConfig,
    })
    .eq('id', automationId)
    .select('*')
    .single()

  if (error) throw error
  const updated = data as Automation
  await syncAutomationTrigger(updated)
  return updated
}

export async function duplicateAutomation(
  automation: Automation,
  userId?: string,
): Promise<Automation> {
  return createAutomation({
    workspaceId: automation.workspace_id,
    instagramAccountId: automation.instagram_account_id,
    name: `${automation.name} (Copy)`,
    description: automation.description,
    triggerType: automation.trigger_type,
    status: 'paused',
    simpleConfig: automation.simple_config,
    createdBy: userId,
  })
}

export async function deleteAutomation(automationId: string): Promise<void> {
  const { error } = await supabase
    .from('automations')
    .delete()
    .eq('id', automationId)
  if (error) throw error
}

export async function listAutomationExecutions(params: {
  workspaceId: string
  automationId?: string
  status?: string
  limit?: number
}): Promise<AutomationExecution[]> {
  let query = supabase
    .from('automation_executions')
    .select(
      '*, automation:automations(id, name, trigger_type), contact:contacts(id, username, display_name)',
    )
    .eq('workspace_id', params.workspaceId)
    .order('created_at', { ascending: false })
    .limit(params.limit ?? 50)

  if (params.automationId) {
    query = query.eq('automation_id', params.automationId)
  }
  if (params.status && params.status !== 'all') {
    query = query.eq('status', params.status)
  }

  const { data, error } = await query
  if (error) throw error
  return (data ?? []) as AutomationExecution[]
}

export async function listAutomationVersions(
  automationId: string,
): Promise<AutomationVersion[]> {
  const { data, error } = await supabase
    .from('automation_versions')
    .select('*')
    .eq('automation_id', automationId)
    .order('version_number', { ascending: false })

  if (error) throw error
  return (data ?? []) as AutomationVersion[]
}

export async function saveWorkflowDraft(params: {
  automation: Automation
  nodes: WorkflowNodeDTO[]
  edges: WorkflowEdgeDTO[]
  viewport?: { x: number; y: number; zoom: number }
  userId?: string
  publish?: boolean
}): Promise<{ version: AutomationVersion; validationErrors: string[] }> {
  const validationErrors = validateWorkflowGraph(params.nodes, params.edges)
  if (params.publish && validationErrors.length > 0) {
    throw new Error(validationErrors[0] ?? 'Workflow validation failed')
  }

  const versions = await listAutomationVersions(params.automation.id)
  const latestDraft = versions.find((v) => v.status === 'draft')
  const nextVersionNumber = (versions[0]?.version_number ?? 0) + 1

  let savedVersion: AutomationVersion

  if (latestDraft && !params.publish) {
    const { data, error } = await supabase
      .from('automation_versions')
      .update({
        nodes: params.nodes,
        edges: params.edges,
        viewport: params.viewport ?? latestDraft.viewport,
        validation_errors: validationErrors,
      })
      .eq('id', latestDraft.id)
      .select('*')
      .single()
    if (error) throw error
    savedVersion = data as AutomationVersion
  } else {
    if (params.publish) {
      await supabase
        .from('automation_versions')
        .update({ status: 'archived' })
        .eq('automation_id', params.automation.id)
        .eq('status', 'published')
    }

    const { data, error } = await supabase
      .from('automation_versions')
      .insert({
        automation_id: params.automation.id,
        workspace_id: params.automation.workspace_id,
        version_number: latestDraft ? latestDraft.version_number : nextVersionNumber,
        status: params.publish ? 'published' : 'draft',
        nodes: params.nodes,
        edges: params.edges,
        viewport: params.viewport ?? { x: 0, y: 0, zoom: 1 },
        validation_errors: validationErrors,
        created_by: params.userId ?? null,
        published_at: params.publish ? new Date().toISOString() : null,
      })
      .select('*')
      .single()

    if (error && latestDraft) {
      // Update existing draft row to published
      const { data: updated, error: updErr } = await supabase
        .from('automation_versions')
        .update({
          status: params.publish ? 'published' : 'draft',
          nodes: params.nodes,
          edges: params.edges,
          viewport: params.viewport ?? latestDraft.viewport,
          validation_errors: validationErrors,
          published_at: params.publish ? new Date().toISOString() : null,
        })
        .eq('id', latestDraft.id)
        .select('*')
        .single()
      if (updErr) throw updErr
      savedVersion = updated as AutomationVersion
    } else if (error) {
      throw error
    } else {
      savedVersion = data as AutomationVersion
    }
  }

  if (params.publish) {
    const extracted = extractSimpleConfigFromWorkflow(
      params.nodes,
      params.automation.simple_config,
    )
    const updated = await updateAutomation(params.automation.id, {
      triggerType: extracted.triggerType ?? params.automation.trigger_type,
      simpleConfig: extracted.config,
      status: 'active',
    })
    await supabase
      .from('automations')
      .update({ published_version_id: savedVersion.id })
      .eq('id', updated.id)
  }

  return { version: savedVersion, validationErrors }
}

export async function listTrackedLinks(
  workspaceId: string,
): Promise<TrackedLink[]> {
  const { data, error } = await supabase
    .from('tracked_links')
    .select('*')
    .eq('workspace_id', workspaceId)
    .order('created_at', { ascending: false })

  if (error) throw error
  return (data ?? []) as TrackedLink[]
}
