import * as React from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Download, Plus, Search, Tag as TagIcon, Users, X } from 'lucide-react'
import { useWorkspace } from '@/app/providers/WorkspaceProvider'
import { formatRelativeTime, safeErrorMessage } from '@/lib/utils'
import {
  assignTagToContact,
  createTag,
  listContacts,
  listTags,
  removeTagFromContact,
  serializeContactsToCsv,
  updateContact,
} from '@/modules/contacts/contactsService'
import type { Contact } from '@/types/domain'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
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
import { useToast } from '@/components/ui/toaster'

export function ContactsPage() {
  const { activeWorkspace, canEdit } = useWorkspace()
  const qc = useQueryClient()
  const { toast } = useToast()

  const [search, setSearch] = React.useState('')
  const [tagFilter, setTagFilter] = React.useState('all')
  const [selected, setSelected] = React.useState<Contact | null>(null)
  const [editEmail, setEditEmail] = React.useState('')
  const [editPhone, setEditPhone] = React.useState('')
  const [editNotes, setEditNotes] = React.useState('')
  const [newTagName, setNewTagName] = React.useState('')
  const [saving, setSaving] = React.useState(false)

  const contactsQuery = useQuery({
    queryKey: ['contacts', activeWorkspace?.id],
    queryFn: () => listContacts(activeWorkspace!.id),
    enabled: Boolean(activeWorkspace?.id),
  })

  const tagsQuery = useQuery({
    queryKey: ['tags', activeWorkspace?.id],
    queryFn: () => listTags(activeWorkspace!.id),
    enabled: Boolean(activeWorkspace?.id),
  })

  const contacts = (contactsQuery.data ?? []).filter((c) => {
    const matchesSearch =
      !search.trim() ||
      (c.username ?? '').toLowerCase().includes(search.toLowerCase()) ||
      (c.email ?? '').toLowerCase().includes(search.toLowerCase()) ||
      (c.display_name ?? '').toLowerCase().includes(search.toLowerCase())
    const matchesTag =
      tagFilter === 'all' || (c.tags ?? []).some((t) => t.id === tagFilter)
    return matchesSearch && matchesTag
  })

  const tags = tagsQuery.data ?? []

  const openContact = (contact: Contact) => {
    setSelected(contact)
    setEditEmail(contact.email ?? '')
    setEditPhone(contact.phone ?? '')
    setEditNotes(contact.notes ?? '')
  }

  const handleSaveContact = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!selected) return
    setSaving(true)
    try {
      await updateContact(selected.id, {
        email: editEmail.trim() || null,
        phone: editPhone.trim() || null,
        notes: editNotes,
      })
      await qc.invalidateQueries({ queryKey: ['contacts'] })
      setSelected(null)
      toast({ title: 'Contact updated', variant: 'success' })
    } catch (err) {
      toast({
        title: 'Update failed',
        description: safeErrorMessage(err),
        variant: 'error',
      })
    } finally {
      setSaving(false)
    }
  }

  const handleAddTag = async () => {
    if (!activeWorkspace || !selected || !newTagName.trim()) return
    try {
      const tag = await createTag({
        workspaceId: activeWorkspace.id,
        name: newTagName.trim(),
      })
      await assignTagToContact({
        workspaceId: activeWorkspace.id,
        contactId: selected.id,
        tagId: tag.id,
      })
      setNewTagName('')
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['contacts'] }),
        qc.invalidateQueries({ queryKey: ['tags'] }),
      ])
      setSelected((prev) =>
        prev
          ? {
              ...prev,
              tags: [...(prev.tags ?? []).filter((t) => t.id !== tag.id), tag],
            }
          : null,
      )
    } catch (err) {
      toast({
        title: 'Tag error',
        description: safeErrorMessage(err),
        variant: 'error',
      })
    }
  }

  const handleRemoveTag = async (contactId: string, tagId: string) => {
    try {
      await removeTagFromContact({ contactId, tagId })
      await qc.invalidateQueries({ queryKey: ['contacts'] })
      setSelected((prev) =>
        prev
          ? { ...prev, tags: (prev.tags ?? []).filter((t) => t.id !== tagId) }
          : null,
      )
    } catch (err) {
      toast({
        title: 'Failed to remove tag',
        description: safeErrorMessage(err),
        variant: 'error',
      })
    }
  }

  const handleExportCsv = () => {
    const csv = serializeContactsToCsv(contacts)
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `socialflow-contacts-${new Date().toISOString().slice(0, 10)}.csv`
    link.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Contacts & Leads</h1>
          <p className="text-xs text-muted-foreground">
            CRM records captured from Instagram comments, DMs, and lead automations.
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          disabled={contacts.length === 0}
          onClick={handleExportCsv}
        >
          <Download className="h-3.5 w-3.5" />
          Export CSV
        </Button>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative w-64">
          <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search username or email..."
            className="pl-8 text-xs"
          />
        </div>
        <Select value={tagFilter} onValueChange={setTagFilter}>
          <SelectTrigger className="w-44 text-xs">
            <SelectValue placeholder="Filter by tag" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All tags</SelectItem>
            {tags.map((t) => (
              <SelectItem key={t.id} value={t.id}>
                {t.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {contacts.length === 0 ? (
        <EmptyState
          icon={Users}
          title="No contacts yet"
          description="Contacts are automatically created whenever an Instagram user comments on a post or sends a DM."
        />
      ) : (
        <Card>
          <CardHeader>
            <CardTitle>Contacts ({contacts.length})</CardTitle>
          </CardHeader>
          <CardContent className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b text-muted-foreground">
                <tr>
                  <th className="py-2.5 pr-4 font-medium">User</th>
                  <th className="py-2.5 pr-4 font-medium">Email / Phone</th>
                  <th className="py-2.5 pr-4 font-medium">Tags</th>
                  <th className="py-2.5 pr-4 font-medium">Source</th>
                  <th className="py-2.5 pr-4 font-medium">Last Interaction</th>
                  <th className="py-2.5 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {contacts.map((c) => (
                  <tr key={c.id} className="hover:bg-muted/40">
                    <td className="py-3 pr-4">
                      <span className="font-medium">
                        @{c.username ?? c.ig_user_id}
                      </span>
                    </td>
                    <td className="py-3 pr-4 text-muted-foreground">
                      {c.email || c.phone || '—'}
                    </td>
                    <td className="py-3 pr-4">
                      <div className="flex flex-wrap gap-1">
                        {(c.tags ?? []).map((t) => (
                          <Badge key={t.id} variant="secondary">
                            {t.name}
                          </Badge>
                        ))}
                      </div>
                    </td>
                    <td className="py-3 pr-4 text-muted-foreground">
                      {c.source_automation?.name ?? 'Direct'}
                    </td>
                    <td className="py-3 pr-4 text-muted-foreground">
                      {formatRelativeTime(c.last_interaction_at)}
                    </td>
                    <td className="py-3 text-right">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => openContact(c)}
                      >
                        Manage
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>
      )}

      <Dialog open={Boolean(selected)} onOpenChange={() => setSelected(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              @{selected?.username ?? selected?.ig_user_id}
            </DialogTitle>
          </DialogHeader>
          {selected ? (
            <form onSubmit={handleSaveContact} className="space-y-4">
              <div className="space-y-1.5">
                <Label>Tags</Label>
                <div className="flex flex-wrap gap-1.5">
                  {(selected.tags ?? []).map((t) => (
                    <Badge key={t.id} variant="secondary" className="gap-1">
                      <TagIcon className="h-3 w-3" />
                      {t.name}
                      {canEdit ? (
                        <button
                          type="button"
                          onClick={() => handleRemoveTag(selected.id, t.id)}
                        >
                          <X className="h-3 w-3" />
                        </button>
                      ) : null}
                    </Badge>
                  ))}
                </div>
                {canEdit ? (
                  <div className="flex gap-2 pt-1">
                    <Input
                      value={newTagName}
                      onChange={(e) => setNewTagName(e.target.value)}
                      placeholder="Add tag..."
                      className="h-8 text-xs"
                    />
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={handleAddTag}
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Add
                    </Button>
                  </div>
                ) : null}
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label>Email</Label>
                  <Input
                    type="email"
                    value={editEmail}
                    onChange={(e) => setEditEmail(e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <Label>Phone</Label>
                  <Input
                    value={editPhone}
                    onChange={(e) => setEditPhone(e.target.value)}
                  />
                </div>
              </div>

              <div className="space-y-1">
                <Label>Notes</Label>
                <Textarea
                  rows={3}
                  value={editNotes}
                  onChange={(e) => setEditNotes(e.target.value)}
                />
              </div>

              {canEdit ? (
                <div className="flex justify-end gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setSelected(null)}
                  >
                    Cancel
                  </Button>
                  <Button type="submit" disabled={saving}>
                    {saving ? 'Saving...' : 'Save Contact'}
                  </Button>
                </div>
              ) : null}
            </form>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  )
}
