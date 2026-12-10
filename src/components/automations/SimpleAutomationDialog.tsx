import * as React from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { Plus, X } from 'lucide-react'
import { z } from 'zod'
import { safeErrorMessage } from '@/lib/utils'
import {
  createAutomation,
  updateAutomation,
} from '@/modules/automations/automationService'
import {
  buildAutomationMessage,
  DEFAULT_PUBLIC_COMMENT_REPLIES,
} from '@/modules/automations/matcher'
import { fetchAccountMedia, type InstagramMediaItem } from '@/modules/instagram/instagramService'
import type {
  Automation,
  InstagramAccount,
  LinkDisplayStyle,
  MatchMode,
  TriggerType,
} from '@/types/domain'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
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

const automationSchema = z.object({
  name: z.string().min(2, 'Name is required').max(120),
  description: z.string().max(300).optional(),
  instagramAccountId: z.string().min(1, 'Select an Instagram account'),
  triggerType: z.enum([
    'post_comment',
    'reel_comment',
    'dm_received',
    'dm_keyword',
    'story_reply',
    'story_mention',
  ]),
  matchMode: z.enum(['any', 'all', 'exact', 'contains']),
  keywordsRaw: z.string(),
  excludedKeywordsRaw: z.string().optional(),
  caseSensitive: z.boolean(),
  targetMediaId: z.string().optional(),
  privateReplyText: z.string().min(1, 'Reply message is required').max(950),
  publicCommentReplyEnabled: z.boolean(),
  publicCommentReplies: z.array(z.string().max(400)),
  trackedUrl: z
    .string()
    .url('Enter a valid https:// URL')
    .optional()
    .or(z.literal('')),
  linkStyle: z.enum(['button', 'text']),
  linkButtonText: z
    .string()
    .max(20, 'Button label must be 20 characters or less')
    .optional(),
  tagNamesRaw: z.string().optional(),
  captureLead: z.boolean(),
  useAiReply: z.boolean(),
  isActive: z.boolean(),
})

type AutomationFormValues = z.infer<typeof automationSchema>

function parseCsv(value?: string): string[] {
  return (value ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
}

export function SimpleAutomationDialog({
  open,
  onOpenChange,
  workspaceId,
  userId,
  accounts,
  editing,
  onSaved,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  workspaceId: string
  userId?: string
  accounts: InstagramAccount[]
  editing: Automation | null
  onSaved: () => void
}) {
  const { toast } = useToast()
  const [saving, setSaving] = React.useState(false)
  const [mediaList, setMediaList] = React.useState<InstagramMediaItem[]>([])
  const [activeReplyIdx, setActiveReplyIdx] = React.useState(0)

  const form = useForm<AutomationFormValues>({
    resolver: zodResolver(automationSchema),
    defaultValues: {
      name: '',
      description: '',
      instagramAccountId: accounts[0]?.id ?? '',
      triggerType: 'reel_comment',
      matchMode: 'any',
      keywordsRaw: 'GUIDE',
      excludedKeywordsRaw: '',
      caseSensitive: false,
      targetMediaId: '',
      privateReplyText:
        'Hey @{{username}}! Here is the free guide you asked for: {{link}}',
      publicCommentReplyEnabled: true,
      publicCommentReplies: [...DEFAULT_PUBLIC_COMMENT_REPLIES],
      trackedUrl: '',
      linkStyle: 'button',
      linkButtonText: 'Open Link',
      tagNamesRaw: '',
      captureLead: false,
      useAiReply: false,
      isActive: true,
    },
  })

  React.useEffect(() => {
    if (!open) return
    if (editing) {
      const savedReplies = (editing.simple_config.publicCommentReplies ?? [])
        .map((s) => s.trim())
        .filter(Boolean)
      if (savedReplies.length === 0 && editing.simple_config.publicCommentReplyText?.trim()) {
        savedReplies.push(editing.simple_config.publicCommentReplyText.trim())
      }
      const hasPublicReply =
        editing.simple_config.publicCommentReplyEnabled !== undefined
          ? Boolean(editing.simple_config.publicCommentReplyEnabled)
          : savedReplies.length > 0

      form.reset({
        name: editing.name,
        description: editing.description,
        instagramAccountId: editing.instagram_account_id,
        triggerType: editing.trigger_type,
        matchMode: editing.simple_config.matchMode ?? 'any',
        keywordsRaw: (editing.simple_config.keywords ?? []).join(', '),
        excludedKeywordsRaw: (editing.simple_config.excludedKeywords ?? []).join(', '),
        caseSensitive: Boolean(editing.simple_config.caseSensitive),
        targetMediaId: editing.simple_config.targetMediaId ?? '',
        privateReplyText: editing.simple_config.privateReplyText ?? '',
        publicCommentReplyEnabled: hasPublicReply,
        publicCommentReplies:
          savedReplies.length > 0
            ? savedReplies
            : [...DEFAULT_PUBLIC_COMMENT_REPLIES],
        trackedUrl: editing.simple_config.trackedUrl ?? '',
        linkStyle: editing.simple_config.linkStyle ?? 'button',
        linkButtonText: editing.simple_config.linkButtonText ?? 'Open Link',
        tagNamesRaw: (editing.simple_config.tagNames ?? []).join(', '),
        captureLead: Boolean(editing.simple_config.captureLead),
        useAiReply: Boolean(editing.simple_config.useAiReply),
        isActive: editing.status === 'active',
      })
      setActiveReplyIdx(0)
    } else {
      form.reset({
        name: '',
        description: '',
        instagramAccountId: accounts[0]?.id ?? '',
        triggerType: 'reel_comment',
        matchMode: 'any',
        keywordsRaw: 'GUIDE',
        excludedKeywordsRaw: '',
        caseSensitive: false,
        targetMediaId: '',
        privateReplyText:
          'Hey @{{username}}! Here is the free guide you asked for: {{link}}',
        publicCommentReplyEnabled: true,
        publicCommentReplies: [...DEFAULT_PUBLIC_COMMENT_REPLIES],
        trackedUrl: '',
        linkStyle: 'button',
        linkButtonText: 'Open Link',
        tagNamesRaw: '',
        captureLead: false,
        useAiReply: false,
        isActive: true,
      })
      setActiveReplyIdx(0)
    }
  }, [accounts, editing, form, open])

  const selectedAccountId = form.watch('instagramAccountId')
  const triggerType = form.watch('triggerType')
  const watchedTrackedUrl = form.watch('trackedUrl')
  const watchedLinkStyle = form.watch('linkStyle')
  const watchedButtonText = form.watch('linkButtonText')
  const watchedReplyText = form.watch('privateReplyText')
  const publicReplyEnabled = form.watch('publicCommentReplyEnabled')
  const publicReplies = form.watch('publicCommentReplies')

  const dmPreview = React.useMemo(
    () =>
      buildAutomationMessage({
        template: watchedReplyText || '',
        username: 'alex',
        keyword: 'GUIDE',
        trackedUrl: watchedTrackedUrl?.trim() || '',
        linkStyle: watchedLinkStyle,
        linkButtonText: watchedButtonText,
      }),
    [watchedButtonText, watchedLinkStyle, watchedReplyText, watchedTrackedUrl],
  )

  React.useEffect(() => {
    if (!open || !selectedAccountId) return
    if (!triggerType.includes('comment')) {
      setMediaList([])
      return
    }
    fetchAccountMedia(workspaceId, selectedAccountId)
      .then(setMediaList)
      .catch(() => setMediaList([]))
  }, [open, selectedAccountId, triggerType, workspaceId])

  const onSubmit = async (values: AutomationFormValues) => {
    setSaving(true)
    try {
      const cleanedPublicReplies = values.publicCommentReplyEnabled
        ? values.publicCommentReplies.map((s) => s.trim()).filter(Boolean)
        : []

      const simpleConfig = {
        keywords: parseCsv(values.keywordsRaw),
        excludedKeywords: parseCsv(values.excludedKeywordsRaw),
        matchMode: values.matchMode as MatchMode,
        caseSensitive: values.caseSensitive,
        targetMediaId: values.targetMediaId?.trim() || null,
        privateReplyText: values.privateReplyText.trim(),
        publicCommentReplyEnabled:
          values.publicCommentReplyEnabled && cleanedPublicReplies.length > 0,
        publicCommentReplies: cleanedPublicReplies,
        publicCommentReplyText: cleanedPublicReplies[0] ?? '',
        trackedUrl: values.trackedUrl?.trim() || '',
        linkStyle: values.linkStyle as LinkDisplayStyle,
        linkButtonText: values.linkButtonText?.trim() || 'Open Link',
        tagNames: parseCsv(values.tagNamesRaw),
        captureLead: values.captureLead,
        useAiReply: values.useAiReply,
      }

      if (editing) {
        await updateAutomation(editing.id, {
          name: values.name,
          description: values.description ?? '',
          instagramAccountId: values.instagramAccountId,
          triggerType: values.triggerType as TriggerType,
          status: values.isActive ? 'active' : 'paused',
          simpleConfig,
        })
        toast({ title: 'Automation updated', variant: 'success' })
      } else {
        await createAutomation({
          workspaceId,
          instagramAccountId: values.instagramAccountId,
          name: values.name,
          description: values.description ?? '',
          triggerType: values.triggerType as TriggerType,
          status: values.isActive ? 'active' : 'paused',
          simpleConfig,
          createdBy: userId,
        })
        toast({ title: 'Automation created', variant: 'success' })
      }
      onSaved()
      onOpenChange(false)
    } catch (err) {
      toast({
        title: 'Save failed',
        description: safeErrorMessage(err),
        variant: 'error',
      })
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {editing ? 'Edit Automation' : 'Create Automation'}
          </DialogTitle>
          <DialogDescription>
            Configure a Comment-to-DM, DM keyword, or Story interaction rule.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="auto-name">Automation Name</Label>
              <Input
                id="auto-name"
                placeholder="Reel GUIDE -> Free Template"
                {...form.register('name')}
              />
              {form.formState.errors.name ? (
                <p className="text-xs text-destructive">
                  {form.formState.errors.name.message}
                </p>
              ) : null}
            </div>

            <div className="space-y-1.5">
              <Label>Instagram Account</Label>
              <Select
                value={form.watch('instagramAccountId')}
                onValueChange={(v) => form.setValue('instagramAccountId', v)}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Select account" />
                </SelectTrigger>
                <SelectContent>
                  {accounts.map((acc) => (
                    <SelectItem key={acc.id} value={acc.id}>
                      @{acc.username}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label>Trigger</Label>
              <Select
                value={form.watch('triggerType')}
                onValueChange={(v) =>
                  form.setValue('triggerType', v as TriggerType)
                }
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

            <div className="space-y-1.5">
              <Label>Keyword Match Mode</Label>
              <Select
                value={form.watch('matchMode')}
                onValueChange={(v) => form.setValue('matchMode', v as MatchMode)}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="any">Match Any Keyword (Contains)</SelectItem>
                  <SelectItem value="all">Match All Keywords</SelectItem>
                  <SelectItem value="exact">Exact Keyword Match</SelectItem>
                  <SelectItem value="contains">Contains Substring</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="keywordsRaw">Keywords (comma-separated)</Label>
              <Input
                id="keywordsRaw"
                placeholder="GUIDE, TEMPLATE, SEND"
                {...form.register('keywordsRaw')}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="excludedKeywordsRaw">Excluded Keywords</Label>
              <Input
                id="excludedKeywordsRaw"
                placeholder="spam, bot"
                {...form.register('excludedKeywordsRaw')}
              />
            </div>
          </div>

          {triggerType.includes('comment') && mediaList.length > 0 ? (
            <div className="space-y-1.5">
              <Label>Specific Post / Reel (Optional)</Label>
              <Select
                value={form.watch('targetMediaId') || 'all'}
                onValueChange={(v) =>
                  form.setValue('targetMediaId', v === 'all' ? '' : v)
                }
              >
                <SelectTrigger>
                  <SelectValue placeholder="All posts & reels" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All posts &amp; reels</SelectItem>
                  {mediaList.map((m) => (
                    <SelectItem key={m.id} value={m.id}>
                      {(m.caption ?? m.id).slice(0, 60)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          ) : null}

          <div className="space-y-1.5">
            <Label htmlFor="privateReplyText">
              DM / Private Reply Message{' '}
              <span className="font-normal text-muted-foreground">
                (supports {'{{username}}'} and {'{{link}}'})
              </span>
            </Label>
            <Textarea
              id="privateReplyText"
              rows={3}
              {...form.register('privateReplyText')}
            />
            {form.formState.errors.privateReplyText ? (
              <p className="text-xs text-destructive">
                {form.formState.errors.privateReplyText.message}
              </p>
            ) : null}
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="trackedUrl">Optional Tracked Link URL</Label>
              <Input
                id="trackedUrl"
                placeholder="https://yoursite.com/guide"
                {...form.register('trackedUrl')}
              />
              {form.formState.errors.trackedUrl ? (
                <p className="text-xs text-destructive">
                  {form.formState.errors.trackedUrl.message}
                </p>
              ) : null}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="tagNamesRaw">Auto-Tag Contact</Label>
              <Input
                id="tagNamesRaw"
                placeholder="lead, guide-download"
                {...form.register('tagNamesRaw')}
              />
            </div>
          </div>

          {watchedTrackedUrl?.trim() ? (
            <div className="space-y-3 rounded-md border bg-muted/30 p-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label>Link Display Style</Label>
                  <Select
                    value={watchedLinkStyle}
                    onValueChange={(v) =>
                      form.setValue('linkStyle', v as LinkDisplayStyle)
                    }
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="button">
                        Interactive Button Card
                      </SelectItem>
                      <SelectItem value="text">
                        Formatted Text (Spaced Link)
                      </SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                {watchedLinkStyle === 'button' ? (
                  <div className="space-y-1.5">
                    <Label htmlFor="linkButtonText">
                      Button Label{' '}
                      <span className="font-normal text-muted-foreground">
                        (max 20 chars)
                      </span>
                    </Label>
                    <Input
                      id="linkButtonText"
                      maxLength={20}
                      placeholder="Open Link"
                      {...form.register('linkButtonText')}
                    />
                    {form.formState.errors.linkButtonText ? (
                      <p className="text-xs text-destructive">
                        {form.formState.errors.linkButtonText.message}
                      </p>
                    ) : null}
                  </div>
                ) : null}
              </div>

              <div className="space-y-1.5">
                <span className="text-[11px] font-medium text-muted-foreground">
                  Instagram DM Preview
                </span>
                <div className="max-w-xs overflow-hidden rounded-xl border bg-background text-xs shadow-xs">
                  <div className="whitespace-pre-wrap px-3 py-2">
                    {dmPreview.text}
                  </div>
                  {dmPreview.button ? (
                    <div className="border-t bg-muted/40 px-3 py-2 text-center font-medium text-primary">
                      {dmPreview.button.title}
                    </div>
                  ) : null}
                </div>
                {watchedLinkStyle === 'button' && triggerType.includes('comment') ? (
                  <p className="text-[11px] text-muted-foreground">
                    Note: Meta allows button cards in Comment-to-DM replies when the commenter follows you; if Meta blocks non-followers (error 1545133), switch to Formatted Text.
                  </p>
                ) : null}
              </div>
            </div>
          ) : null}

          {triggerType.includes('comment') ? (
            <div className="space-y-3 rounded-xl border border-white/[0.08] bg-[#131318] p-3.5">
              <div className="flex items-center justify-between gap-2">
                <Label
                  htmlFor="public-reply-toggle"
                  className="cursor-pointer text-xs font-medium text-zinc-200"
                >
                  Reply to their comments under the post
                </Label>
                <Switch
                  id="public-reply-toggle"
                  checked={publicReplyEnabled}
                  onCheckedChange={(checked) => {
                    form.setValue('publicCommentReplyEnabled', checked)
                    if (checked && publicReplies.length === 0) {
                      form.setValue('publicCommentReplies', [
                        ...DEFAULT_PUBLIC_COMMENT_REPLIES,
                      ])
                      setActiveReplyIdx(0)
                    }
                  }}
                />
              </div>

              {publicReplyEnabled ? (
                <div className="space-y-2">
                  {publicReplies.map((replyVal, idx) => (
                    <div key={idx} className="flex items-center gap-2">
                      <Input
                        value={replyVal}
                        maxLength={400}
                        placeholder="e.g. Just sent it to your DMs ✨"
                        onFocus={() => setActiveReplyIdx(idx)}
                        onChange={(e) => {
                          const next = [...publicReplies]
                          next[idx] = e.target.value
                          form.setValue('publicCommentReplies', next)
                        }}
                        className="h-9 border-white/[0.09] bg-[#0f0f13] text-xs"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          if (publicReplies.length <= 1) {
                            form.setValue('publicCommentReplyEnabled', false)
                            return
                          }
                          const next = publicReplies.filter((_, i) => i !== idx)
                          form.setValue('publicCommentReplies', next)
                          setActiveReplyIdx(Math.max(0, Math.min(activeReplyIdx, next.length - 1)))
                        }}
                        title="Remove reply"
                        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-white/[0.09] bg-[#0f0f13] text-zinc-400 transition-colors hover:border-white/[0.18] hover:text-white"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}

                  <div className="flex flex-wrap items-center gap-2 pt-0.5">
                    {publicReplies.length < 10 ? (
                      <button
                        type="button"
                        onClick={() => {
                          const next = [...publicReplies, '']
                          form.setValue('publicCommentReplies', next)
                          setActiveReplyIdx(next.length - 1)
                        }}
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-dashed border-violet-500/40 bg-violet-500/10 px-3 text-xs font-medium text-violet-300 transition-colors hover:bg-violet-500/20"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        Add another reply
                      </button>
                    ) : null}

                    <button
                      type="button"
                      onClick={() => {
                        const targetIdx = Math.min(
                          activeReplyIdx,
                          Math.max(0, publicReplies.length - 1),
                        )
                        const current = publicReplies[targetIdx] ?? ''
                        const separator =
                          current && !current.endsWith(' ') ? ' ' : ''
                        const next = [...publicReplies]
                        next[targetIdx] = `${current}${separator}@{{username}}`
                        form.setValue('publicCommentReplies', next)
                      }}
                      className="inline-flex h-8 items-center rounded-lg border border-white/[0.1] bg-[#1a1a22] px-2.5 font-mono text-[11px] text-zinc-300 transition-colors hover:border-white/[0.2] hover:text-white"
                    >
                      {'{{username}}'}
                    </button>
                  </div>

                  <p className="text-[11px] text-zinc-500">
                    Replies rotate at random to look natural.
                  </p>
                </div>
              ) : null}
            </div>
          ) : null}

          <div className="grid gap-3 rounded-md border p-3 sm:grid-cols-2">
            <label className="flex items-center justify-between text-xs">
              <span>Case-sensitive matching</span>
              <Switch
                checked={form.watch('caseSensitive')}
                onCheckedChange={(v) => form.setValue('caseSensitive', v)}
              />
            </label>
            <label className="flex items-center justify-between text-xs">
              <span>Capture as CRM Lead</span>
              <Switch
                checked={form.watch('captureLead')}
                onCheckedChange={(v) => form.setValue('captureLead', v)}
              />
            </label>
            <label className="flex items-center justify-between text-xs">
              <span>AI Assistant Fallback/Reply</span>
              <Switch
                checked={form.watch('useAiReply')}
                onCheckedChange={(v) => form.setValue('useAiReply', v)}
              />
            </label>
            <label className="flex items-center justify-between text-xs">
              <span>Activate immediately</span>
              <Switch
                checked={form.watch('isActive')}
                onCheckedChange={(v) => form.setValue('isActive', v)}
              />
            </label>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? 'Saving...' : editing ? 'Save Changes' : 'Create Automation'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}
