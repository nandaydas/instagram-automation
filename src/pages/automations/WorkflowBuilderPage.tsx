import * as React from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  addEdge,
  Background,
  Controls,
  MiniMap,
  ReactFlow,
  ReactFlowProvider,
  useEdgesState,
  useNodesState,
  type Connection,
  type Edge,
  type Node,
} from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  CheckSquare,
  Filter,
  GitBranch,
  MessageSquare,
  Rocket,
  Save,
  Send,
  Tag,
  Trash2,
  UserPlus,
  Zap,
} from 'lucide-react'
import { useAuth } from '@/app/providers/AuthProvider'
import { useWorkspace } from '@/app/providers/WorkspaceProvider'
import { safeErrorMessage } from '@/lib/utils'
import {
  listAutomations,
  listAutomationVersions,
  saveWorkflowDraft,
} from '@/modules/automations/automationService'
import {
  buildDefaultWorkflowGraph,
  validateWorkflowGraph,
} from '@/modules/automations/matcher'
import type {
  WorkflowEdgeDTO,
  WorkflowNodeData,
  WorkflowNodeDTO,
  WorkflowNodeType,
} from '@/types/domain'
import { WorkflowNodeCard } from '@/components/workflow-builder/WorkflowNodeCard'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { EmptyState } from '@/components/ui/empty-state'
import { Input, Textarea } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { useToast } from '@/components/ui/toaster'

const nodeTypes = {
  trigger: WorkflowNodeCard,
  condition: WorkflowNodeCard,
  private_reply: WorkflowNodeCard,
  send_dm: WorkflowNodeCard,
  ai_response: WorkflowNodeCard,
  capture_lead: WorkflowNodeCard,
  add_tag: WorkflowNodeCard,
  end: WorkflowNodeCard,
}

const PALETTE_ITEMS: Array<{
  type: WorkflowNodeType
  label: string
  icon: typeof Zap
  defaultConfig: Record<string, unknown>
}> = [
  {
    type: 'trigger',
    label: 'Trigger',
    icon: Zap,
    defaultConfig: { triggerType: 'reel_comment', targetMediaId: '' },
  },
  {
    type: 'condition',
    label: 'Condition',
    icon: Filter,
    defaultConfig: {
      matchMode: 'any',
      keywords: 'GUIDE',
      excludedKeywords: '',
      caseSensitive: false,
    },
  },
  {
    type: 'private_reply',
    label: 'Private Comment Reply',
    icon: MessageSquare,
    defaultConfig: {
      message: 'Hey @{{username}}! Here is your link: {{link}}',
      trackedUrl: '',
      linkStyle: 'button',
      linkButtonText: 'Open Link',
    },
  },
  {
    type: 'send_dm',
    label: 'Send DM',
    icon: Send,
    defaultConfig: {
      message: 'Thanks for messaging us, @{{username}}!',
      trackedUrl: '',
      linkStyle: 'button',
      linkButtonText: 'Open Link',
    },
  },
  {
    type: 'ai_response',
    label: 'AI Response',
    icon: Bot,
    defaultConfig: { fallback: 'Thanks for reaching out!' },
  },
  {
    type: 'capture_lead',
    label: 'Capture Lead',
    icon: UserPlus,
    defaultConfig: { captureEmail: true },
  },
  {
    type: 'add_tag',
    label: 'Add Tag',
    icon: Tag,
    defaultConfig: { tagName: 'vip-lead' },
  },
  {
    type: 'end',
    label: 'End',
    icon: CheckSquare,
    defaultConfig: {},
  },
]

type FlowNode = Node<WorkflowNodeData & Record<string, unknown>>

function BuilderCanvas() {
  const { automationId } = useParams()
  const navigate = useNavigate()
  const { user } = useAuth()
  const { activeWorkspace, canEdit } = useWorkspace()
  const qc = useQueryClient()
  const { toast } = useToast()

  const automationsQuery = useQuery({
    queryKey: ['automations', activeWorkspace?.id],
    queryFn: () => listAutomations(activeWorkspace!.id),
    enabled: Boolean(activeWorkspace?.id),
  })

  const automations = automationsQuery.data ?? []
  const selectedAutomation =
    automations.find((a) => a.id === automationId) ?? automations[0] ?? null

  const versionsQuery = useQuery({
    queryKey: ['automation-versions', selectedAutomation?.id],
    queryFn: () => listAutomationVersions(selectedAutomation!.id),
    enabled: Boolean(selectedAutomation?.id),
  })

  const [nodes, setNodes, onNodesChange] = useNodesState<FlowNode>([])
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([])
  const [selectedNodeId, setSelectedNodeId] = React.useState<string | null>(null)
  const [saving, setSaving] = React.useState(false)

  React.useEffect(() => {
    if (!selectedAutomation) return
    const versions = versionsQuery.data ?? []
    const latest = versions[0]
    if (latest && Array.isArray(latest.nodes) && latest.nodes.length > 0) {
      setNodes(latest.nodes as unknown as FlowNode[])
      setEdges((latest.edges ?? []) as Edge[])
    } else {
      const def = buildDefaultWorkflowGraph(
        selectedAutomation.trigger_type,
        selectedAutomation.simple_config,
      )
      setNodes(def.nodes as unknown as FlowNode[])
      setEdges(def.edges as Edge[])
    }
    setSelectedNodeId(null)
  }, [selectedAutomation, setEdges, setNodes, versionsQuery.data])

  const onConnect = React.useCallback(
    (connection: Connection) => {
      setEdges((eds) => addEdge(connection, eds))
    },
    [setEdges],
  )

  const addNodeToCanvas = (
    item: (typeof PALETTE_ITEMS)[number],
    position = { x: 260, y: 180 },
  ) => {
    const newId = `node-${crypto.randomUUID().slice(0, 8)}`
    const newNode: FlowNode = {
      id: newId,
      type: item.type,
      position,
      data: {
        label: item.label,
        nodeType: item.type,
        config: { ...item.defaultConfig },
      },
    }
    setNodes((nds) => [...nds, newNode])
    setSelectedNodeId(newId)
  }

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault()
    const type = e.dataTransfer.getData('application/socialflow-node') as WorkflowNodeType
    const item = PALETTE_ITEMS.find((p) => p.type === type)
    if (!item) return
    const bounds = e.currentTarget.getBoundingClientRect()
    addNodeToCanvas(item, {
      x: Math.max(20, e.clientX - bounds.left - 110),
      y: Math.max(20, e.clientY - bounds.top - 40),
    })
  }

  const selectedNode = nodes.find((n) => n.id === selectedNodeId) ?? null

  const updateSelectedNodeConfig = (key: string, value: unknown) => {
    if (!selectedNodeId) return
    setNodes((nds) =>
      nds.map((n) =>
        n.id === selectedNodeId
          ? {
              ...n,
              data: {
                ...n.data,
                config: { ...n.data.config, [key]: value },
              },
            }
          : n,
      ),
    )
  }

  const updateSelectedNodeLabel = (label: string) => {
    if (!selectedNodeId) return
    setNodes((nds) =>
      nds.map((n) =>
        n.id === selectedNodeId ? { ...n, data: { ...n.data, label } } : n,
      ),
    )
  }

  const deleteSelectedNode = () => {
    if (!selectedNodeId) return
    setNodes((nds) => nds.filter((n) => n.id !== selectedNodeId))
    setEdges((eds) =>
      eds.filter((e) => e.source !== selectedNodeId && e.target !== selectedNodeId),
    )
    setSelectedNodeId(null)
  }

  const dtoNodes: WorkflowNodeDTO[] = nodes.map((n) => ({
    id: n.id,
    type: n.data.nodeType,
    position: n.position,
    data: {
      label: n.data.label,
      nodeType: n.data.nodeType,
      config: n.data.config,
    },
  }))
  const dtoEdges: WorkflowEdgeDTO[] = edges.map((e) => ({
    id: e.id,
    source: e.source,
    target: e.target,
    sourceHandle: e.sourceHandle ?? null,
    targetHandle: e.targetHandle ?? null,
    label: typeof e.label === 'string' ? e.label : undefined,
  }))

  const validationErrors = validateWorkflowGraph(dtoNodes, dtoEdges)

  const handleSave = async (publish: boolean) => {
    if (!selectedAutomation) return
    setSaving(true)
    try {
      await saveWorkflowDraft({
        automation: selectedAutomation,
        nodes: dtoNodes,
        edges: dtoEdges,
        userId: user?.id,
        publish,
      })
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['automation-versions', selectedAutomation.id] }),
        qc.invalidateQueries({ queryKey: ['automations'] }),
      ])
      toast({
        title: publish ? 'Workflow published & activated' : 'Draft saved',
        variant: 'success',
      })
    } catch (err) {
      toast({
        title: publish ? 'Publish failed' : 'Save failed',
        description: safeErrorMessage(err),
        variant: 'error',
      })
    } finally {
      setSaving(false)
    }
  }

  if (automations.length === 0) {
    return (
      <div className="space-y-4">
        <h1 className="text-xl font-semibold tracking-tight">Workflow Builder</h1>
        <EmptyState
          icon={GitBranch}
          title="No automations to edit"
          description="Create an automation first on the Automations page, then customize its multi-step visual flow here."
          action={
            <Button size="sm" onClick={() => navigate('/automations')}>
              Go to Automations
            </Button>
          }
        />
      </div>
    )
  }

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-xl font-semibold tracking-tight">Workflow Builder</h1>
          <Select
            value={selectedAutomation?.id ?? ''}
            onValueChange={(id) => navigate(`/builder/${id}`)}
          >
            <SelectTrigger className="w-64">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {automations.map((a) => (
                <SelectItem key={a.id} value={a.id}>
                  {a.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Badge variant={validationErrors.length === 0 ? 'success' : 'warning'}>
            {validationErrors.length === 0 ? (
              <span className="flex items-center gap-1">
                <CheckCircle2 className="h-3 w-3" /> Valid Flow
              </span>
            ) : (
              <span className="flex items-center gap-1">
                <AlertTriangle className="h-3 w-3" /> {validationErrors.length} issue(s)
              </span>
            )}
          </Badge>
        </div>

        {canEdit ? (
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={saving}
              onClick={() => handleSave(false)}
            >
              <Save className="h-3.5 w-3.5" />
              Save Draft
            </Button>
            <Button
              size="sm"
              disabled={saving || validationErrors.length > 0}
              onClick={() => handleSave(true)}
            >
              <Rocket className="h-3.5 w-3.5" />
              Publish
            </Button>
          </div>
        ) : null}
      </div>

      {validationErrors.length > 0 ? (
        <div className="rounded-md border border-amber-300 bg-amber-50/70 px-3 py-2 text-xs text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
          {validationErrors.join(' · ')}
        </div>
      ) : null}

      {/* 3-Column Editor */}
      <div className="grid gap-4 lg:grid-cols-[220px_1fr_280px]">
        {/* Palette */}
        <Card className="h-fit">
          <CardHeader className="p-3.5">
            <CardTitle className="text-xs">Nodes (Drag or Click)</CardTitle>
          </CardHeader>
          <CardContent className="space-y-1.5 p-3.5 pt-0">
            {PALETTE_ITEMS.map((item) => {
              const Icon = item.icon
              return (
                <button
                  key={item.type}
                  type="button"
                  draggable={canEdit}
                  onDragStart={(e) =>
                    e.dataTransfer.setData('application/socialflow-node', item.type)
                  }
                  onClick={() => canEdit && addNodeToCanvas(item)}
                  className="flex w-full items-center gap-2 rounded-md border bg-background px-2.5 py-2 text-left text-xs font-medium hover:bg-accent"
                >
                  <Icon className="h-3.5 w-3.5 text-muted-foreground" />
                  <span>{item.label}</span>
                </button>
              )
            })}
          </CardContent>
        </Card>

        {/* Canvas */}
        <div
          className="h-[560px] overflow-hidden rounded-xl border border-white/[0.08] bg-[#0e0e13]"
          onDragOver={(e) => e.preventDefault()}
          onDrop={onDrop}
        >
          <ReactFlow
            colorMode="dark"
            nodes={nodes}
            edges={edges}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange}
            onConnect={onConnect}
            onNodeClick={(_e, node) => setSelectedNodeId(node.id)}
            onPaneClick={() => setSelectedNodeId(null)}
            nodeTypes={nodeTypes}
            fitView
          >
            <Background color="#272733" gap={18} size={1} />
            <Controls />
            <MiniMap zoomable pannable />
          </ReactFlow>
        </div>

        {/* Inspector */}
        <Card className="h-fit">
          <CardHeader className="flex flex-row items-center justify-between p-3.5">
            <CardTitle className="text-xs">Node Inspector</CardTitle>
            {selectedNode && canEdit ? (
              <Button
                variant="ghost"
                size="icon"
                className="h-7 w-7"
                onClick={deleteSelectedNode}
              >
                <Trash2 className="h-3.5 w-3.5 text-destructive" />
              </Button>
            ) : null}
          </CardHeader>
          <CardContent className="space-y-3 p-3.5 pt-0">
            {!selectedNode ? (
              <p className="text-xs text-muted-foreground">
                Click any node on the canvas to configure its parameters.
              </p>
            ) : (
              <>
                <div className="space-y-1">
                  <Label>Label</Label>
                  <Input
                    value={selectedNode.data.label}
                    onChange={(e) => updateSelectedNodeLabel(e.target.value)}
                  />
                </div>

                {selectedNode.data.nodeType === 'trigger' ? (
                  <div className="space-y-1">
                    <Label>Trigger Type</Label>
                    <Select
                      value={String(selectedNode.data.config.triggerType ?? 'reel_comment')}
                      onValueChange={(v) => updateSelectedNodeConfig('triggerType', v)}
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="reel_comment">Reel Comments</SelectItem>
                        <SelectItem value="post_comment">Post Comments</SelectItem>
                        <SelectItem value="dm_keyword">DM Keywords</SelectItem>
                        <SelectItem value="dm_received">Any Incoming DM</SelectItem>
                        <SelectItem value="story_reply">Story Replies</SelectItem>
                        <SelectItem value="story_mention">Story Mentions</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                ) : null}

                {selectedNode.data.nodeType === 'condition' ? (
                  <>
                    <div className="space-y-1">
                      <Label>Match Mode</Label>
                      <Select
                        value={String(selectedNode.data.config.matchMode ?? 'any')}
                        onValueChange={(v) => updateSelectedNodeConfig('matchMode', v)}
                      >
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="any">Match Any</SelectItem>
                          <SelectItem value="all">Match All</SelectItem>
                          <SelectItem value="exact">Exact</SelectItem>
                          <SelectItem value="contains">Contains</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <Label>Keywords (CSV)</Label>
                      <Input
                        value={String(selectedNode.data.config.keywords ?? '')}
                        onChange={(e) =>
                          updateSelectedNodeConfig('keywords', e.target.value)
                        }
                      />
                    </div>
                    <div className="space-y-1">
                      <Label>Excluded Keywords</Label>
                      <Input
                        value={String(selectedNode.data.config.excludedKeywords ?? '')}
                        onChange={(e) =>
                          updateSelectedNodeConfig('excludedKeywords', e.target.value)
                        }
                      />
                    </div>
                    <label className="flex items-center justify-between text-xs">
                      <span>Case Sensitive</span>
                      <Switch
                        checked={Boolean(selectedNode.data.config.caseSensitive)}
                        onCheckedChange={(v) =>
                          updateSelectedNodeConfig('caseSensitive', v)
                        }
                      />
                    </label>
                  </>
                ) : null}

                {selectedNode.data.nodeType === 'private_reply' ||
                selectedNode.data.nodeType === 'send_dm' ? (
                  <>
                    <div className="space-y-1">
                      <Label>Message Body</Label>
                      <Textarea
                        rows={4}
                        value={String(selectedNode.data.config.message ?? '')}
                        onChange={(e) =>
                          updateSelectedNodeConfig('message', e.target.value)
                        }
                      />
                    </div>
                    <div className="space-y-1">
                      <Label>Tracked URL (Optional)</Label>
                      <Input
                        value={String(selectedNode.data.config.trackedUrl ?? '')}
                        onChange={(e) =>
                          updateSelectedNodeConfig('trackedUrl', e.target.value)
                        }
                      />
                    </div>
                    {String(selectedNode.data.config.trackedUrl ?? '').trim() ? (
                      <>
                        <div className="space-y-1">
                          <Label>Link Style</Label>
                          <Select
                            value={
                              selectedNode.data.config.linkStyle === 'text'
                                ? 'text'
                                : 'button'
                            }
                            onValueChange={(v) =>
                              updateSelectedNodeConfig('linkStyle', v)
                            }
                          >
                            <SelectTrigger>
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="button">
                                Interactive Button
                              </SelectItem>
                              <SelectItem value="text">
                                Formatted Text (Spaced)
                              </SelectItem>
                            </SelectContent>
                          </Select>
                        </div>
                        {selectedNode.data.config.linkStyle !== 'text' ? (
                          <div className="space-y-1">
                            <Label>Button Label (max 20 chars)</Label>
                            <Input
                              maxLength={20}
                              value={String(
                                selectedNode.data.config.linkButtonText ?? 'Open Link',
                              )}
                              onChange={(e) =>
                                updateSelectedNodeConfig(
                                  'linkButtonText',
                                  e.target.value,
                                )
                              }
                            />
                          </div>
                        ) : null}
                      </>
                    ) : null}
                  </>
                ) : null}

                {selectedNode.data.nodeType === 'add_tag' ? (
                  <div className="space-y-1">
                    <Label>Tag Name</Label>
                    <Input
                      value={String(selectedNode.data.config.tagName ?? '')}
                      onChange={(e) =>
                        updateSelectedNodeConfig('tagName', e.target.value)
                      }
                    />
                  </div>
                ) : null}
              </>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  )
}

export function WorkflowBuilderPage() {
  return (
    <ReactFlowProvider>
      <BuilderCanvas />
    </ReactFlowProvider>
  )
}
