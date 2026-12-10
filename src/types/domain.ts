export type WorkspaceRole = 'owner' | 'admin' | 'editor' | 'viewer'

export type TriggerType =
  | 'post_comment'
  | 'reel_comment'
  | 'dm_received'
  | 'dm_keyword'
  | 'story_reply'
  | 'story_mention'

export type MatchMode = 'any' | 'all' | 'exact' | 'contains'

export type AutomationStatus = 'draft' | 'active' | 'paused' | 'archived'

export type InstagramAccountStatus =
  | 'connected'
  | 'expiring'
  | 'expired'
  | 'disconnected'

export interface Profile {
  id: string
  email: string
  full_name: string
  avatar_url: string | null
  default_workspace_id: string | null
  created_at: string
  updated_at: string
}

export interface Workspace {
  id: string
  name: string
  slug: string
  owner_id: string
  plan_tier: 'free' | 'pro' | 'agency'
  settings: Record<string, unknown>
  created_at: string
  updated_at: string
}

export interface WorkspaceMember {
  id: string
  workspace_id: string
  user_id: string
  role: WorkspaceRole
  invited_by: string | null
  joined_at: string
  created_at: string
  profile?: Pick<Profile, 'id' | 'email' | 'full_name' | 'avatar_url'>
}

export interface InstagramAccount {
  id: string
  workspace_id: string
  ig_user_id: string
  ig_scoped_id: string | null
  username: string
  name: string | null
  account_type: string
  profile_picture_url: string | null
  followers_count: number
  media_count: number
  scopes: string[]
  token_expires_at: string | null
  token_last_refreshed_at: string | null
  status: InstagramAccountStatus
  webhook_subscribed: boolean
  last_synced_at: string | null
  created_at: string
  updated_at: string
}

export type LinkDisplayStyle = 'button' | 'text'

export interface SimpleAutomationConfig {
  keywords: string[]
  excludedKeywords: string[]
  matchMode: MatchMode
  caseSensitive: boolean
  targetMediaId?: string | null
  privateReplyText: string
  openingDmEnabled?: boolean
  openingDmText?: string
  openingDmButtonText?: string
  publicCommentReplyText?: string
  publicCommentReplies?: string[]
  publicCommentReplyEnabled?: boolean
  trackedUrl?: string
  trackedLinkId?: string
  trackedShortCode?: string
  linkStyle?: LinkDisplayStyle
  linkButtonText?: string
  useAiReply?: boolean
  captureLead?: boolean
  tagNames?: string[]
}

export type WorkflowNodeType =
  | 'trigger'
  | 'condition'
  | 'send_dm'
  | 'private_reply'
  | 'ai_response'
  | 'capture_lead'
  | 'add_tag'
  | 'end'

export interface WorkflowNodeData {
  label: string
  nodeType: WorkflowNodeType
  config: Record<string, unknown>
}

export interface WorkflowNodeDTO {
  id: string
  type: WorkflowNodeType
  position: { x: number; y: number }
  data: WorkflowNodeData
}

export interface WorkflowEdgeDTO {
  id: string
  source: string
  target: string
  sourceHandle?: string | null
  targetHandle?: string | null
  label?: string
}

export interface Automation {
  id: string
  workspace_id: string
  instagram_account_id: string
  name: string
  description: string
  status: AutomationStatus
  trigger_type: TriggerType
  simple_config: SimpleAutomationConfig
  published_version_id: string | null
  stats_executions: number
  stats_success: number
  stats_failures: number
  created_by: string | null
  created_at: string
  updated_at: string
  instagram_account?: Pick<InstagramAccount, 'id' | 'username' | 'profile_picture_url'>
}

export interface AutomationVersion {
  id: string
  automation_id: string
  workspace_id: string
  version_number: number
  status: 'draft' | 'published' | 'archived'
  nodes: WorkflowNodeDTO[]
  edges: WorkflowEdgeDTO[]
  viewport: { x: number; y: number; zoom: number }
  validation_errors: string[]
  created_by: string | null
  published_at: string | null
  created_at: string
  updated_at: string
}

export interface AutomationExecution {
  id: string
  workspace_id: string
  automation_id: string
  automation_version_id: string | null
  webhook_event_id: string | null
  instagram_account_id: string
  contact_id: string | null
  trigger_type: string
  external_target_id: string | null
  status: 'queued' | 'running' | 'succeeded' | 'skipped' | 'failed'
  actions_taken: Array<Record<string, unknown>>
  error_code: string | null
  error_message: string | null
  duration_ms: number | null
  created_at: string
  automation?: Pick<Automation, 'id' | 'name' | 'trigger_type'>
  contact?: Pick<Contact, 'id' | 'username' | 'display_name'>
}

export interface Tag {
  id: string
  workspace_id: string
  name: string
  color: string
  created_at: string
}

export interface Contact {
  id: string
  workspace_id: string
  instagram_account_id: string
  ig_user_id: string
  username: string | null
  display_name: string | null
  profile_pic_url: string | null
  email: string | null
  phone: string | null
  notes: string
  custom_fields: Record<string, unknown>
  source_automation_id: string | null
  first_interaction_at: string
  last_interaction_at: string
  created_at: string
  tags?: Tag[]
  source_automation?: Pick<Automation, 'id' | 'name'> | null
}

export interface Lead {
  id: string
  workspace_id: string
  contact_id: string
  automation_id: string | null
  email: string | null
  phone: string | null
  full_name: string | null
  metadata: Record<string, unknown>
  captured_at: string
}

export interface Conversation {
  id: string
  workspace_id: string
  instagram_account_id: string
  contact_id: string
  last_message_preview: string
  last_message_at: string
  unread_count: number
  window_expires_at: string | null
  status: 'open' | 'resolved' | 'archived'
  contact?: Contact
  instagram_account?: Pick<InstagramAccount, 'id' | 'username'>
}

export interface ConversationMessage {
  id: string
  workspace_id: string
  conversation_id: string
  external_message_id: string | null
  direction: 'inbound' | 'outbound'
  message_type:
    | 'text'
    | 'private_reply'
    | 'comment_reply'
    | 'story_reply'
    | 'story_mention'
    | 'media'
  body: string
  metadata: Record<string, unknown>
  automation_id: string | null
  sent_by_user_id: string | null
  status: 'queued' | 'sent' | 'delivered' | 'failed'
  sent_at: string
}

export interface TrackedLink {
  id: string
  workspace_id: string
  automation_id: string | null
  short_code: string
  destination_url: string
  title: string
  click_count: number
  is_active: boolean
  created_at: string
}

export interface AiSettings {
  id: string
  workspace_id: string
  enabled: boolean
  provider: 'gemini'
  model: string
  tone: 'professional' | 'friendly' | 'concise' | 'playful'
  system_instructions: string
  fallback_message: string
  max_context_messages: number
  updated_at: string
}

export interface AiKnowledgeItem {
  id: string
  workspace_id: string
  title: string
  category: 'faq' | 'product' | 'policy' | 'general'
  content: string
  is_active: boolean
  created_at: string
  updated_at: string
}

export interface AuditLog {
  id: string
  workspace_id: string
  actor_user_id: string | null
  action: string
  resource_type: string
  resource_id: string | null
  metadata: Record<string, unknown>
  created_at: string
}

export interface UserDmQuota {
  user_id: string
  dms_sent: number
  dm_limit: number
  updated_at: string
}
