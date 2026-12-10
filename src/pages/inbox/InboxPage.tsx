import * as React from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Bot, Clock, Inbox, Search, Send } from 'lucide-react'
import { useAuth } from '@/app/providers/AuthProvider'
import { useWorkspace } from '@/app/providers/WorkspaceProvider'
import { formatRelativeTime, safeErrorMessage } from '@/lib/utils'
import { generateAiTestReply } from '@/modules/ai/aiService'
import { isWithinTwentyFourHourMessagingWindow } from '@/modules/automations/matcher'
import {
  listConversationMessages,
  listConversations,
  markConversationRead,
  sendManualReply,
  updateConversationStatus,
} from '@/modules/messaging/messagingService'
import { fetchUserDmQuota } from '@/modules/workspaces/workspaceService'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { EmptyState } from '@/components/ui/empty-state'
import { Input, Textarea } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { useToast } from '@/components/ui/toaster'

export function InboxPage() {
  const { user } = useAuth()
  const { activeWorkspace, canEdit } = useWorkspace()
  const qc = useQueryClient()
  const { toast } = useToast()

  const quotaQuery = useQuery({
    queryKey: ['user-dm-quota', user?.id],
    queryFn: () => fetchUserDmQuota(user!.id),
    enabled: Boolean(user?.id),
  })
  const quotaReached = Boolean(
    quotaQuery.data && quotaQuery.data.dms_sent >= quotaQuery.data.dm_limit,
  )

  const [search, setSearch] = React.useState('')
  const [selectedId, setSelectedId] = React.useState<string | null>(null)
  const [draft, setDraft] = React.useState('')
  const [sending, setSending] = React.useState(false)
  const [draftingAi, setDraftingAi] = React.useState(false)

  const conversationsQuery = useQuery({
    queryKey: ['conversations', activeWorkspace?.id],
    queryFn: () => listConversations(activeWorkspace!.id),
    enabled: Boolean(activeWorkspace?.id),
  })

  const conversations = (conversationsQuery.data ?? []).filter((c) => {
    if (!search.trim()) return true
    const q = search.toLowerCase()
    return (
      (c.contact?.username ?? '').toLowerCase().includes(q) ||
      (c.contact?.display_name ?? '').toLowerCase().includes(q) ||
      c.last_message_preview.toLowerCase().includes(q)
    )
  })

  const activeConversation =
    conversations.find((c) => c.id === selectedId) ?? conversations[0] ?? null

  const messagesQuery = useQuery({
    queryKey: ['conversation-messages', activeConversation?.id],
    queryFn: () => listConversationMessages(activeConversation!.id),
    enabled: Boolean(activeConversation?.id),
  })

  React.useEffect(() => {
    if (activeConversation && activeConversation.unread_count > 0) {
      markConversationRead(activeConversation.id)
        .then(() => qc.invalidateQueries({ queryKey: ['conversations'] }))
        .catch(() => {})
    }
  }, [activeConversation, qc])

  const windowOpen = activeConversation
    ? isWithinTwentyFourHourMessagingWindow(activeConversation.window_expires_at)
    : false

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!activeWorkspace || !activeConversation || !draft.trim()) return
    setSending(true)
    try {
      await sendManualReply({
        workspaceId: activeWorkspace.id,
        conversationId: activeConversation.id,
        text: draft,
      })
      setDraft('')
      await Promise.all([
        qc.invalidateQueries({
          queryKey: ['conversation-messages', activeConversation.id],
        }),
        qc.invalidateQueries({ queryKey: ['conversations'] }),
        qc.invalidateQueries({ queryKey: ['user-dm-quota'] }),
      ])
    } catch (err) {
      toast({
        title: 'Could not send message',
        description: safeErrorMessage(err),
        variant: 'error',
      })
    } finally {
      setSending(false)
    }
  }

  const handleAiDraft = async () => {
    if (!activeWorkspace || !activeConversation) return
    const messages = messagesQuery.data ?? []
    const lastInbound = [...messages]
      .reverse()
      .find((m) => m.direction === 'inbound')
    setDraftingAi(true)
    try {
      const res = await generateAiTestReply({
        workspaceId: activeWorkspace.id,
        userMessage: lastInbound?.body ?? activeConversation.last_message_preview,
        conversationId: activeConversation.id,
      })
      setDraft(res.replyText)
    } catch (err) {
      toast({
        title: 'AI draft failed',
        description: safeErrorMessage(err),
        variant: 'error',
      })
    } finally {
      setDraftingAi(false)
    }
  }

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">Inbox</h1>
        <p className="text-xs text-muted-foreground">
          Manage Instagram DM threads, automated replies, and 24-hour messaging windows.
        </p>
      </div>

      {conversations.length === 0 && !search ? (
        <EmptyState
          icon={Inbox}
          title="Your inbox is empty"
          description="Incoming Instagram DMs, story replies, and automated private replies will appear here."
        />
      ) : (
        <div className="grid h-[640px] gap-4 lg:grid-cols-[300px_1fr_260px]">
          {/* Left: Conversations */}
          <Card className="flex flex-col overflow-hidden">
            <div className="border-b p-3">
              <div className="relative">
                <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
                <Input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search contacts..."
                  className="pl-8 text-xs"
                />
              </div>
            </div>
            <div className="flex-1 divide-y overflow-y-auto">
              {conversations.map((conv) => (
                <button
                  key={conv.id}
                  type="button"
                  onClick={() => setSelectedId(conv.id)}
                  className={`flex w-full flex-col gap-1 p-3 text-left text-xs transition-colors hover:bg-accent/60 ${
                    activeConversation?.id === conv.id ? 'bg-accent' : ''
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate font-semibold">
                      @{conv.contact?.username ?? conv.contact?.ig_user_id ?? 'user'}
                    </span>
                    <div className="flex items-center gap-1">
                      {conv.unread_count > 0 ? (
                        <Badge className="h-4 px-1.5 text-[10px]">
                          {conv.unread_count}
                        </Badge>
                      ) : null}
                    </div>
                  </div>
                  <p className="line-clamp-1 text-muted-foreground">
                    {conv.last_message_preview || 'No messages yet'}
                  </p>
                  <span className="text-[11px] text-muted-foreground">
                    {formatRelativeTime(conv.last_message_at)}
                  </span>
                </button>
              ))}
            </div>
          </Card>

          {/* Center: Message Thread */}
          <Card className="flex flex-col overflow-hidden">
            {activeConversation ? (
              <>
                <div className="flex items-center justify-between border-b px-4 py-3">
                  <div>
                    <p className="text-sm font-semibold">
                      @{activeConversation.contact?.username ?? 'Instagram User'}
                    </p>
                    <p className="text-[11px] text-muted-foreground">
                      via @{activeConversation.instagram_account?.username ?? 'account'}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge variant={windowOpen ? 'success' : 'warning'}>
                      <Clock className="mr-1 h-3 w-3" />
                      {windowOpen ? '24h Window Open' : '24h Window Closed'}
                    </Badge>
                    <Select
                      value={activeConversation.status}
                      onValueChange={(v) =>
                        updateConversationStatus(
                          activeConversation.id,
                          v as 'open' | 'resolved' | 'archived',
                        ).then(() => qc.invalidateQueries({ queryKey: ['conversations'] }))
                      }
                    >
                      <SelectTrigger className="h-8 w-28 text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="open">Open</SelectItem>
                        <SelectItem value="resolved">Resolved</SelectItem>
                        <SelectItem value="archived">Archived</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                <div className="flex-1 space-y-3 overflow-y-auto p-4">
                  {(messagesQuery.data ?? []).map((msg) => {
                    const isOutbound = msg.direction === 'outbound'
                    const linkButton =
                      msg.metadata &&
                      typeof msg.metadata.linkButton === 'object' &&
                      msg.metadata.linkButton !== null
                        ? (msg.metadata.linkButton as { title?: string; url?: string })
                        : null
                    return (
                      <div
                        key={msg.id}
                        className={`flex flex-col ${
                          isOutbound ? 'items-end' : 'items-start'
                        }`}
                      >
                        <div
                          className={`max-w-[78%] overflow-hidden rounded-lg text-xs ${
                            isOutbound
                              ? 'bg-primary text-primary-foreground'
                              : 'border bg-muted'
                          }`}
                        >
                          <p className="whitespace-pre-wrap px-3.5 py-2">{msg.body}</p>
                          {linkButton?.title || linkButton?.url ? (
                            linkButton.url ? (
                              <a
                                href={linkButton.url}
                                target="_blank"
                                rel="noreferrer"
                                className={`block border-t px-3.5 py-1.5 text-center font-medium underline-offset-2 hover:underline ${
                                  isOutbound
                                    ? 'border-primary-foreground/20 bg-primary-foreground/10 text-primary-foreground'
                                    : 'bg-background text-primary'
                                }`}
                              >
                                {linkButton.title || 'Open Link'}
                              </a>
                            ) : (
                              <div
                                className={`border-t px-3.5 py-1.5 text-center font-medium ${
                                  isOutbound
                                    ? 'border-primary-foreground/20 bg-primary-foreground/10 text-primary-foreground'
                                    : 'bg-background text-zinc-200'
                                }`}
                              >
                                {linkButton.title}
                              </div>
                            )
                          ) : null}
                        </div>
                        <span className="mt-1 text-[10px] text-muted-foreground">
                          {msg.message_type === 'private_reply'
                            ? 'Private Reply · '
                            : msg.automation_id
                              ? 'Automated · '
                              : ''}
                          {formatRelativeTime(msg.sent_at)}
                        </span>
                      </div>
                    )
                  })}
                </div>

                {canEdit ? (
                  <form onSubmit={handleSend} className="border-t p-3">
                    <div className="flex gap-2">
                      <Textarea
                        rows={2}
                        value={draft}
                        onChange={(e) => setDraft(e.target.value)}
                        placeholder={
                          quotaReached
                            ? `Per-user ${quotaQuery.data?.dm_limit ?? 100} DM hard limit reached`
                            : windowOpen
                              ? 'Write a reply...'
                              : '24-hour Meta messaging window closed'
                        }
                        disabled={!windowOpen || quotaReached || sending}
                        className="min-h-[56px] resize-none text-xs"
                      />
                      <div className="flex flex-col gap-1.5">
                        <Button
                          type="submit"
                          size="sm"
                          disabled={
                            !windowOpen || quotaReached || sending || !draft.trim()
                          }
                        >
                          <Send className="h-3.5 w-3.5" />
                          Send
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={!windowOpen || draftingAi}
                          onClick={handleAiDraft}
                          title="Draft reply with AI Assistant"
                        >
                          <Bot className="h-3.5 w-3.5" />
                          AI
                        </Button>
                      </div>
                    </div>
                  </form>
                ) : null}
              </>
            ) : (
              <div className="flex flex-1 items-center justify-center text-xs text-muted-foreground">
                Select a conversation
              </div>
            )}
          </Card>

          {/* Right: Contact Details */}
          <Card className="hidden flex-col overflow-y-auto p-4 lg:flex">
            {activeConversation?.contact ? (
              <div className="space-y-4 text-xs">
                <div>
                  <h3 className="font-semibold">Contact Details</h3>
                  <p className="mt-1 text-muted-foreground">
                    @{activeConversation.contact.username ?? 'unknown'}
                  </p>
                </div>
                <div className="space-y-2 border-t pt-3">
                  <div>
                    <span className="text-muted-foreground">IG User ID</span>
                    <p className="font-mono text-[11px]">
                      {activeConversation.contact.ig_user_id}
                    </p>
                  </div>
                  <div>
                    <span className="text-muted-foreground">Email</span>
                    <p>{activeConversation.contact.email || '—'}</p>
                  </div>
                  <div>
                    <span className="text-muted-foreground">First Seen</span>
                    <p>
                      {formatRelativeTime(
                        activeConversation.contact.first_interaction_at,
                      )}
                    </p>
                  </div>
                  <div>
                    <span className="text-muted-foreground">Notes</span>
                    <p className="text-muted-foreground">
                      {activeConversation.contact.notes || 'No notes yet'}
                    </p>
                  </div>
                </div>
              </div>
            ) : null}
          </Card>
        </div>
      )}
    </div>
  )
}
