import * as React from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  createWorkspace,
  listWorkspaceMembers,
  listWorkspaces,
} from '@/modules/workspaces/workspaceService'
import type { Workspace, WorkspaceRole } from '@/types/domain'
import { useAuth } from './AuthProvider'

interface WorkspaceContextValue {
  workspaces: Workspace[]
  activeWorkspace: Workspace | null
  activeRole: WorkspaceRole | null
  canEdit: boolean
  canAdmin: boolean
  loading: boolean
  selectWorkspace: (workspaceId: string) => void
  createNewWorkspace: (name: string) => Promise<Workspace>
  refreshWorkspaces: () => Promise<void>
}

const WorkspaceContext = React.createContext<WorkspaceContextValue | undefined>(
  undefined,
)

const STORAGE_KEY = 'socialflow.activeWorkspaceId'

export function WorkspaceProvider({ children }: { children: React.ReactNode }) {
  const { user, profile } = useAuth()
  const qc = useQueryClient()
  const [selectedId, setSelectedId] = React.useState<string | null>(() =>
    typeof window !== 'undefined' ? window.localStorage.getItem(STORAGE_KEY) : null,
  )

  const workspacesQuery = useQuery({
    queryKey: ['workspaces', user?.id],
    queryFn: listWorkspaces,
    enabled: Boolean(user),
  })

  const workspaces = workspacesQuery.data ?? []

  const activeWorkspace = React.useMemo(() => {
    if (workspaces.length === 0) return null
    return (
      workspaces.find((w) => w.id === selectedId) ??
      workspaces.find((w) => w.id === profile?.default_workspace_id) ??
      workspaces[0] ??
      null
    )
  }, [profile?.default_workspace_id, selectedId, workspaces])

  React.useEffect(() => {
    if (activeWorkspace?.id && activeWorkspace.id !== selectedId) {
      setSelectedId(activeWorkspace.id)
      window.localStorage.setItem(STORAGE_KEY, activeWorkspace.id)
    }
  }, [activeWorkspace?.id, selectedId])

  const membersQuery = useQuery({
    queryKey: ['workspace-members', activeWorkspace?.id],
    queryFn: () => listWorkspaceMembers(activeWorkspace!.id),
    enabled: Boolean(activeWorkspace?.id && user?.id),
  })

  const activeRole = React.useMemo<WorkspaceRole | null>(() => {
    if (!user || !activeWorkspace) return null
    if (activeWorkspace.owner_id === user.id) return 'owner'
    const member = (membersQuery.data ?? []).find((m) => m.user_id === user.id)
    return member?.role ?? null
  }, [activeWorkspace, membersQuery.data, user])

  const canEdit = activeRole === 'owner' || activeRole === 'admin' || activeRole === 'editor'
  const canAdmin = activeRole === 'owner' || activeRole === 'admin'

  const selectWorkspace = React.useCallback((workspaceId: string) => {
    setSelectedId(workspaceId)
    window.localStorage.setItem(STORAGE_KEY, workspaceId)
  }, [])

  const createNewWorkspace = React.useCallback(
    async (name: string) => {
      if (!user) throw new Error('Must be signed in to create a workspace')
      const created = await createWorkspace({ name, ownerId: user.id })
      await qc.invalidateQueries({ queryKey: ['workspaces'] })
      selectWorkspace(created.id)
      return created
    },
    [qc, selectWorkspace, user],
  )

  const refreshWorkspaces = React.useCallback(async () => {
    await qc.invalidateQueries({ queryKey: ['workspaces'] })
  }, [qc])

  return (
    <WorkspaceContext.Provider
      value={{
        workspaces,
        activeWorkspace,
        activeRole,
        canEdit,
        canAdmin,
        loading: workspacesQuery.isLoading,
        selectWorkspace,
        createNewWorkspace,
        refreshWorkspaces,
      }}
    >
      {children}
    </WorkspaceContext.Provider>
  )
}

export function useWorkspace() {
  const ctx = React.useContext(WorkspaceContext)
  if (!ctx) throw new Error('useWorkspace must be used within WorkspaceProvider')
  return ctx
}
