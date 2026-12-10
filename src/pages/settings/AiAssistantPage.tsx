import * as React from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Bot, Plus, Sparkles, Trash2 } from 'lucide-react'
import { useAuth } from '@/app/providers/AuthProvider'
import { useWorkspace } from '@/app/providers/WorkspaceProvider'
import { safeErrorMessage } from '@/lib/utils'
import {
  deleteAiKnowledgeItem,
  generateAiTestReply,
  getAiSettings,
  listAiKnowledge,
  saveAiSettings,
  upsertAiKnowledgeItem,
} from '@/modules/ai/aiService'
import type { AiKnowledgeItem, AiSettings } from '@/types/domain'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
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

export function AiAssistantPage() {
  const { user } = useAuth()
  const { activeWorkspace, canAdmin, canEdit } = useWorkspace()
  const qc = useQueryClient()
  const { toast } = useToast()

  const settingsQuery = useQuery({
    queryKey: ['ai-settings', activeWorkspace?.id],
    queryFn: () => getAiSettings(activeWorkspace!.id),
    enabled: Boolean(activeWorkspace?.id),
  })

  const knowledgeQuery = useQuery({
    queryKey: ['ai-knowledge', activeWorkspace?.id],
    queryFn: () => listAiKnowledge(activeWorkspace!.id),
    enabled: Boolean(activeWorkspace?.id),
  })

  const [enabled, setEnabled] = React.useState(false)
  const [model, setModel] = React.useState('gemini-3.5-flash-lite')
  const [tone, setTone] = React.useState<AiSettings['tone']>('friendly')
  const [systemInstructions, setSystemInstructions] = React.useState('')
  const [fallbackMessage, setFallbackMessage] = React.useState(
    'Thanks for reaching out! A team member will reply shortly.',
  )
  const [maxContext, setMaxContext] = React.useState('6')
  const [savingSettings, setSavingSettings] = React.useState(false)

  // Knowledge form
  const [kTitle, setKTitle] = React.useState('')
  const [kCategory, setKCategory] =
    React.useState<AiKnowledgeItem['category']>('faq')
  const [kContent, setKContent] = React.useState('')

  // Test playground
  const [testPrompt, setTestPrompt] = React.useState('How much is shipping?')
  const [testResult, setTestResult] = React.useState<{
    replyText: string
    provider: string
    usedFallback: boolean
    aiConfigured: boolean
  } | null>(null)
  const [testing, setTesting] = React.useState(false)

  React.useEffect(() => {
    const s = settingsQuery.data
    if (!s) return
    setEnabled(s.enabled)
    setModel(s.model)
    setTone(s.tone)
    setSystemInstructions(s.system_instructions)
    setFallbackMessage(s.fallback_message)
    setMaxContext(String(s.max_context_messages))
  }, [settingsQuery.data])

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!activeWorkspace || !user) return
    setSavingSettings(true)
    try {
      await saveAiSettings({
        workspaceId: activeWorkspace.id,
        userId: user.id,
        enabled,
        model,
        tone,
        systemInstructions,
        fallbackMessage,
        maxContextMessages: Number(maxContext) || 6,
      })
      await qc.invalidateQueries({ queryKey: ['ai-settings'] })
      toast({ title: 'AI Assistant settings saved', variant: 'success' })
    } catch (err) {
      toast({
        title: 'Save failed',
        description: safeErrorMessage(err),
        variant: 'error',
      })
    } finally {
      setSavingSettings(false)
    }
  }

  const handleAddKnowledge = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!activeWorkspace || !kTitle.trim() || !kContent.trim()) return
    try {
      await upsertAiKnowledgeItem({
        workspaceId: activeWorkspace.id,
        title: kTitle,
        category: kCategory,
        content: kContent,
        isActive: true,
      })
      setKTitle('')
      setKContent('')
      await qc.invalidateQueries({ queryKey: ['ai-knowledge'] })
      toast({ title: 'Knowledge entry added', variant: 'success' })
    } catch (err) {
      toast({
        title: 'Could not add knowledge entry',
        description: safeErrorMessage(err),
        variant: 'error',
      })
    }
  }

  const handleTest = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!activeWorkspace || !testPrompt.trim()) return
    setTesting(true)
    try {
      const res = await generateAiTestReply({
        workspaceId: activeWorkspace.id,
        userMessage: testPrompt,
      })
      setTestResult(res)
    } catch (err) {
      toast({
        title: 'Test failed',
        description: safeErrorMessage(err),
        variant: 'error',
      })
    } finally {
      setTesting(false)
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">AI Assistant</h1>
        <p className="text-xs text-muted-foreground">
          Optional Google Gemini DM assistant powered securely through the{' '}
          <code className="font-mono">ai-reply</code> Edge Function. Works cleanly
          with deterministic FAQ fallbacks even if no Gemini key is set.
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        {/* Settings */}
        <Card>
          <CardHeader>
            <CardTitle>Assistant Configuration</CardTitle>
            <CardDescription>
              Control tone, Gemini model, custom instructions, and fallback replies.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSaveSettings} className="space-y-4">
              <label className="flex items-center justify-between rounded-md border p-3 text-xs font-medium">
                <span>Enable AI replies for this workspace</span>
                <Switch
                  checked={enabled}
                  onCheckedChange={setEnabled}
                  disabled={!canAdmin}
                />
              </label>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label>Tone</Label>
                  <Select
                    value={tone}
                    onValueChange={(v) => setTone(v as AiSettings['tone'])}
                    disabled={!canAdmin}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="friendly">Friendly</SelectItem>
                      <SelectItem value="professional">Professional</SelectItem>
                      <SelectItem value="concise">Concise</SelectItem>
                      <SelectItem value="playful">Playful</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label>Gemini Model</Label>
                  <Input
                    value={model}
                    onChange={(e) => setModel(e.target.value)}
                    disabled={!canAdmin}
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <Label>Custom Instructions</Label>
                <Textarea
                  rows={3}
                  value={systemInstructions}
                  onChange={(e) => setSystemInstructions(e.target.value)}
                  placeholder="Always greet users warmly and link them to our pricing FAQ when asked about plans."
                  disabled={!canAdmin}
                />
              </div>

              <div className="space-y-1.5">
                <Label>Fallback Message (used when Gemini key is absent or unavailable)</Label>
                <Textarea
                  rows={2}
                  value={fallbackMessage}
                  onChange={(e) => setFallbackMessage(e.target.value)}
                  disabled={!canAdmin}
                />
              </div>

              {canAdmin ? (
                <Button type="submit" disabled={savingSettings}>
                  {savingSettings ? 'Saving...' : 'Save Settings'}
                </Button>
              ) : null}
            </form>
          </CardContent>
        </Card>

        {/* Playground */}
        <Card>
          <CardHeader>
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-muted-foreground" />
              <CardTitle>Test AI Reply</CardTitle>
            </div>
            <CardDescription>
              Preview how the backend AI provider responds using your FAQ knowledge.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <form onSubmit={handleTest} className="space-y-3">
              <div className="space-y-1.5">
                <Label>Simulated Customer DM</Label>
                <Input
                  value={testPrompt}
                  onChange={(e) => setTestPrompt(e.target.value)}
                  placeholder="Ask a customer question..."
                />
              </div>
              <Button type="submit" variant="outline" disabled={testing}>
                <Bot className="h-3.5 w-3.5" />
                {testing ? 'Generating...' : 'Generate Preview'}
              </Button>
            </form>

            {testResult ? (
              <div className="space-y-2 rounded-md border bg-muted/40 p-3 text-xs">
                <div className="flex items-center gap-2">
                  <Badge variant={testResult.usedFallback ? 'secondary' : 'success'}>
                    Provider: {testResult.provider}
                  </Badge>
                  {!testResult.aiConfigured ? (
                    <Badge variant="outline">GEMINI_API_KEY not set (fallback)</Badge>
                  ) : null}
                </div>
                <p className="whitespace-pre-wrap">{testResult.replyText}</p>
              </div>
            ) : null}
          </CardContent>
        </Card>
      </div>

      {/* Knowledge & FAQs */}
      <Card>
        <CardHeader>
          <CardTitle>Business Knowledge &amp; FAQs</CardTitle>
          <CardDescription>
            Entries here are injected into AI prompts and used for deterministic FAQ
            matching.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {canEdit ? (
            <form
              onSubmit={handleAddKnowledge}
              className="grid gap-3 rounded-md border p-3 md:grid-cols-[1fr_140px_2fr_auto] md:items-end"
            >
              <div className="space-y-1">
                <Label>Title</Label>
                <Input
                  value={kTitle}
                  onChange={(e) => setKTitle(e.target.value)}
                  placeholder="Shipping Policy"
                  required
                />
              </div>
              <div className="space-y-1">
                <Label>Category</Label>
                <Select
                  value={kCategory}
                  onValueChange={(v) =>
                    setKCategory(v as AiKnowledgeItem['category'])
                  }
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="faq">FAQ</SelectItem>
                    <SelectItem value="product">Product</SelectItem>
                    <SelectItem value="policy">Policy</SelectItem>
                    <SelectItem value="general">General</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label>Answer / Details</Label>
                <Input
                  value={kContent}
                  onChange={(e) => setKContent(e.target.value)}
                  placeholder="Free US shipping on orders over $50."
                  required
                />
              </div>
              <Button type="submit" size="sm">
                <Plus className="h-3.5 w-3.5" />
                Add
              </Button>
            </form>
          ) : null}

          <div className="divide-y">
            {(knowledgeQuery.data ?? []).map((item) => (
              <div
                key={item.id}
                className="flex items-start justify-between gap-4 py-3 text-xs"
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold">{item.title}</span>
                    <Badge variant="outline" className="uppercase text-[10px]">
                      {item.category}
                    </Badge>
                  </div>
                  <p className="text-muted-foreground">{item.content}</p>
                </div>
                {canEdit ? (
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={() =>
                      deleteAiKnowledgeItem(item.id).then(() =>
                        qc.invalidateQueries({ queryKey: ['ai-knowledge'] }),
                      )
                    }
                  >
                    <Trash2 className="h-3.5 w-3.5 text-destructive" />
                  </Button>
                ) : null}
              </div>
            ))}
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
