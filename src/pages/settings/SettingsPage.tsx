import * as React from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Trash2, UserPlus } from 'lucide-react'
import { useAuth } from '@/app/providers/AuthProvider'
import { useWorkspace } from '@/app/providers/WorkspaceProvider'
import { formatRelativeTime, safeErrorMessage } from '@/lib/utils'
import { updateProfile } from '@/modules/auth/authService'
import {
  inviteWorkspaceMember,
  listAuditLogs,
  listWorkspaceMembers,
  removeWorkspaceMember,
  updateWorkspace,
  updateWorkspaceMemberRole,
} from '@/modules/workspaces/workspaceService'
import type { WorkspaceRole } from '@/types/domain'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { useToast } from '@/components/ui/toaster'

export function SettingsPage() {
  const { user, profile, refreshProfile } = useAuth()
  const { activeWorkspace, canAdmin, refreshWorkspaces } = useWorkspace()
  const qc = useQueryClient()
  const { toast } = useToast()

  const [fullName, setFullName] = React.useState(profile?.full_name ?? '')
  const [wsName, setWsName] = React.useState(activeWorkspace?.name ?? '')
  const [inviteEmail, setInviteEmail] = React.useState('')
  const [inviteRole, setInviteRole] = React.useState<'admin' | 'editor' | 'viewer'>(
    'editor',
  )

  React.useEffect(() => {
    setFullName(profile?.full_name ?? '')
  }, [profile?.full_name])

  React.useEffect(() => {
    setWsName(activeWorkspace?.name ?? '')
  }, [activeWorkspace?.name])

  const membersQuery = useQuery({
    queryKey: ['workspace-members', activeWorkspace?.id],
    queryFn: () => listWorkspaceMembers(activeWorkspace!.id),
    enabled: Boolean(activeWorkspace?.id),
  })

  const auditQuery = useQuery({
    queryKey: ['audit-logs', activeWorkspace?.id],
    queryFn: () => listAuditLogs(activeWorkspace!.id),
    enabled: Boolean(activeWorkspace?.id && canAdmin),
  })

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!user) return
    try {
      await updateProfile(user.id, { full_name: fullName.trim() })
      await refreshProfile()
      toast({ title: 'Profile updated', variant: 'success' })
    } catch (err) {
      toast({
        title: 'Profile update failed',
        description: safeErrorMessage(err),
        variant: 'error',
      })
    }
  }

  const handleSaveWorkspace = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!activeWorkspace) return
    try {
      await updateWorkspace(activeWorkspace.id, { name: wsName.trim() })
      await refreshWorkspaces()
      toast({ title: 'Workspace renamed', variant: 'success' })
    } catch (err) {
      toast({
        title: 'Workspace update failed',
        description: safeErrorMessage(err),
        variant: 'error',
      })
    }
  }

  const handleInvite = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!activeWorkspace || !inviteEmail.trim()) return
    try {
      const res = await inviteWorkspaceMember({
        workspaceId: activeWorkspace.id,
        email: inviteEmail,
        role: inviteRole,
      })
      if (!res.ok) {
        toast({
          title: 'Could not invite member',
          description: res.reason ?? 'User not found',
          variant: 'error',
        })
        return
      }
      setInviteEmail('')
      await qc.invalidateQueries({ queryKey: ['workspace-members'] })
      toast({ title: 'Member added to workspace', variant: 'success' })
    } catch (err) {
      toast({
        title: 'Invite failed',
        description: safeErrorMessage(err),
        variant: 'error',
      })
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">Settings</h1>
        <p className="text-xs text-muted-foreground">
          Manage your profile, workspace details, team roles, and audit log.
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Your Profile</CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSaveProfile} className="space-y-3">
              <div className="space-y-1">
                <Label>Email</Label>
                <Input value={user?.email ?? ''} disabled />
              </div>
              <div className="space-y-1">
                <Label>Full Name</Label>
                <Input
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                />
              </div>
              <Button type="submit" size="sm">
                Save Profile
              </Button>
            </form>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Workspace</CardTitle>
            <CardDescription>
              Slug: <code className="font-mono">{activeWorkspace?.slug}</code>
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSaveWorkspace} className="space-y-3">
              <div className="space-y-1">
                <Label>Workspace Name</Label>
                <Input
                  value={wsName}
                  onChange={(e) => setWsName(e.target.value)}
                  disabled={!canAdmin}
                />
              </div>
              {canAdmin ? (
                <Button type="submit" size="sm">
                  Save Workspace
                </Button>
              ) : null}
            </form>
          </CardContent>
        </Card>
      </div>

      {/* Team Members */}
      <Card>
        <CardHeader>
          <CardTitle>Workspace Members</CardTitle>
          <CardDescription>
            Role-based access enforced in PostgreSQL RLS (owner, admin, editor,
            viewer).
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {canAdmin ? (
            <form
              onSubmit={handleInvite}
              className="flex flex-wrap items-end gap-2 rounded-md border p-3"
            >
              <div className="min-w-[220px] flex-1 space-y-1">
                <Label>Existing User Email</Label>
                <Input
                  type="email"
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                  placeholder="teammate@company.com"
                  required
                />
              </div>
              <div className="w-36 space-y-1">
                <Label>Role</Label>
                <Select
                  value={inviteRole}
                  onValueChange={(v) =>
                    setInviteRole(v as 'admin' | 'editor' | 'viewer')
                  }
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="admin">Admin</SelectItem>
                    <SelectItem value="editor">Editor</SelectItem>
                    <SelectItem value="viewer">Viewer</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <Button type="submit" size="sm">
                <UserPlus className="h-3.5 w-3.5" />
                Add Member
              </Button>
            </form>
          ) : null}

          <div className="divide-y">
            {(membersQuery.data ?? []).map((m) => (
              <div
                key={m.id}
                className="flex flex-wrap items-center justify-between gap-3 py-3 text-xs"
              >
                <div>
                  <p className="font-medium">
                    {m.profile?.full_name || m.profile?.email || m.user_id}
                  </p>
                  <p className="text-muted-foreground">{m.profile?.email}</p>
                </div>
                <div className="flex items-center gap-2">
                  {canAdmin && m.role !== 'owner' ? (
                    <>
                      <Select
                        value={m.role}
                        onValueChange={(r) =>
                          updateWorkspaceMemberRole(m.id, r as WorkspaceRole).then(
                            () =>
                              qc.invalidateQueries({
                                queryKey: ['workspace-members'],
                              }),
                          )
                        }
                      >
                        <SelectTrigger className="h-8 w-28 text-xs">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="admin">Admin</SelectItem>
                          <SelectItem value="editor">Editor</SelectItem>
                          <SelectItem value="viewer">Viewer</SelectItem>
                        </SelectContent>
                      </Select>
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() =>
                          removeWorkspaceMember(m.id).then(() =>
                            qc.invalidateQueries({
                              queryKey: ['workspace-members'],
                            }),
                          )
                        }
                      >
                        <Trash2 className="h-3.5 w-3.5 text-destructive" />
                      </Button>
                    </>
                  ) : (
                    <Badge variant="secondary" className="capitalize">
                      {m.role}
                    </Badge>
                  )}
                </div>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      {canAdmin ? (
        <Card>
          <CardHeader>
            <CardTitle>Audit Logs</CardTitle>
          </CardHeader>
          <CardContent>
            {(auditQuery.data ?? []).length === 0 ? (
              <p className="text-xs text-muted-foreground">No audit entries yet.</p>
            ) : (
              <div className="divide-y">
                {(auditQuery.data ?? []).map((log) => (
                  <div
                    key={log.id}
                    className="flex items-center justify-between py-2.5 text-xs"
                  >
                    <div>
                      <span className="font-mono font-medium">{log.action}</span>
                      <span className="ml-2 text-muted-foreground">
                        ({log.resource_type})
                      </span>
                    </div>
                    <span className="text-muted-foreground">
                      {formatRelativeTime(log.created_at)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      ) : null}
    </div>
  )
}
