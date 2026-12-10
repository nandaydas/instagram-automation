import { Handle, Position, type NodeProps } from '@xyflow/react'
import {
  Bot,
  CheckSquare,
  Filter,
  MessageSquare,
  Send,
  Tag,
  UserPlus,
  Zap,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import type { WorkflowNodeData, WorkflowNodeType } from '@/types/domain'

const NODE_META: Record<
  WorkflowNodeType,
  { title: string; icon: typeof Zap; accent: string }
> = {
  trigger: { title: 'Trigger', icon: Zap, accent: 'text-amber-600' },
  condition: { title: 'Condition', icon: Filter, accent: 'text-sky-600' },
  private_reply: {
    title: 'Private Reply',
    icon: MessageSquare,
    accent: 'text-emerald-600',
  },
  send_dm: { title: 'Send DM', icon: Send, accent: 'text-indigo-600' },
  ai_response: { title: 'AI Response', icon: Bot, accent: 'text-violet-600' },
  capture_lead: {
    title: 'Capture Lead',
    icon: UserPlus,
    accent: 'text-teal-600',
  },
  add_tag: { title: 'Add Tag', icon: Tag, accent: 'text-orange-600' },
  end: { title: 'End', icon: CheckSquare, accent: 'text-muted-foreground' },
}

export function WorkflowNodeCard({
  data,
  selected,
}: NodeProps & { data: WorkflowNodeData }) {
  const meta = NODE_META[data.nodeType] ?? NODE_META.trigger
  const Icon = meta.icon

  const summary = (() => {
    switch (data.nodeType) {
      case 'trigger':
        return String(data.config.triggerType ?? 'reel_comment')
      case 'condition':
        return String(data.config.keywords ?? 'No keywords set')
      case 'private_reply':
      case 'send_dm':
        return String(data.config.message ?? 'Empty message').slice(0, 56)
      case 'add_tag':
        return String(data.config.tagName ?? 'Unconfigured tag')
      case 'ai_response':
        return 'Uses workspace Gemini knowledge'
      case 'capture_lead':
        return 'Saves contact to CRM leads'
      case 'end':
        return 'Flow terminates'
      default:
        return ''
    }
  })()

  return (
    <div
      className={cn(
        'w-56 rounded-lg border bg-card p-3 shadow-sm transition-shadow',
        selected && 'ring-2 ring-ring',
      )}
    >
      {data.nodeType !== 'trigger' ? (
        <Handle
          type="target"
          position={Position.Left}
          className="!h-2.5 !w-2.5 !border-2 !border-background !bg-foreground"
        />
      ) : null}

      <div className="flex items-center gap-2">
        <Icon className={cn('h-3.5 w-3.5 shrink-0', meta.accent)} />
        <span className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
          {meta.title}
        </span>
      </div>
      <p className="mt-1 truncate text-xs font-semibold">{data.label}</p>
      <p className="mt-1 line-clamp-2 text-[11px] text-muted-foreground">
        {summary}
      </p>

      {data.nodeType !== 'end' ? (
        <Handle
          type="source"
          position={Position.Right}
          className="!h-2.5 !w-2.5 !border-2 !border-background !bg-foreground"
        />
      ) : null}
    </div>
  )
}
