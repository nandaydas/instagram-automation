import * as React from 'react'
import { Navigate, Outlet, useLocation } from 'react-router-dom'
import { Loader2 } from 'lucide-react'
import { useAuth } from '@/app/providers/AuthProvider'
import { useWorkspace } from '@/app/providers/WorkspaceProvider'
import { env } from '@/lib/env'
import { safeErrorMessage } from '@/lib/utils'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { useToast } from '@/components/ui/toaster'

export function ProtectedRoute() {
  const { user, profile, loading: authLoading } = useAuth()
  const {
    workspaces,
    loading: wsLoading,
    createNewWorkspace,
  } = useWorkspace()
  const location = useLocation()
  const { toast } = useToast()
  const provisioningRef = React.useRef(false)

  React.useEffect(() => {
    if (
      authLoading ||
      wsLoading ||
      !user ||
      workspaces.length > 0 ||
      provisioningRef.current
    ) {
      return
    }
    provisioningRef.current = true
    const defaultName = profile?.full_name?.trim()
      ? `${profile.full_name.trim().split(' ')[0]}'s Instagram`
      : 'My Instagram'

    createNewWorkspace(defaultName).catch((err) => {
      provisioningRef.current = false
      toast({
        title: 'Could not initialize account workspace',
        description: safeErrorMessage(err),
        variant: 'error',
      })
    })
  }, [
    authLoading,
    createNewWorkspace,
    profile?.full_name,
    toast,
    user,
    workspaces.length,
    wsLoading,
  ])

  if (!env.isSupabaseConfigured) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background p-6">
        <Card className="w-full max-w-lg">
          <CardHeader>
            <CardTitle className="text-base">Supabase Configuration Required</CardTitle>
            <CardDescription>
              Configure <code className="font-mono">VITE_SUPABASE_URL</code> and{' '}
              <code className="font-mono">VITE_SUPABASE_PUBLISHABLE_KEY</code> in
              your <code className="font-mono">.env</code> file to enable
              authentication and database persistence.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-xs text-muted-foreground">
            <p>1. Copy <code className="font-mono">.env.example</code> to <code className="font-mono">.env</code>.</p>
            <p>2. Run the SQL migrations in <code className="font-mono">supabase/migrations/</code> on your Supabase project.</p>
            <p>3. Restart <code className="font-mono">npm run dev</code>.</p>
          </CardContent>
        </Card>
      </div>
    )
  }

  if (authLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
      </div>
    )
  }

  if (!user) {
    return <Navigate to="/login" state={{ from: location }} replace />
  }

  if (wsLoading || workspaces.length === 0) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
      </div>
    )
  }

  return <Outlet />
}
