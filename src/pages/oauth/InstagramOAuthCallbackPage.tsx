import * as React from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { Loader2, AlertCircle } from 'lucide-react'
import { useQueryClient } from '@tanstack/react-query'
import { useWorkspace } from '@/app/providers/WorkspaceProvider'
import {
  consumeInstagramOAuthReturnPath,
  exchangeInstagramOAuthCode,
} from '@/modules/instagram/instagramService'
import { safeErrorMessage } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { useToast } from '@/components/ui/toaster'

export function InstagramOAuthCallbackPage() {
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const qc = useQueryClient()
  const { activeWorkspace, refreshWorkspaces, selectWorkspace } = useWorkspace()
  const { toast } = useToast()
  const [error, setError] = React.useState<string | null>(null)
  const processedRef = React.useRef(false)

  React.useEffect(() => {
    if (processedRef.current || !activeWorkspace) return
    const code = params.get('code')
    const state = params.get('state')
    const oauthError = params.get('error_description') ?? params.get('error')

    if (oauthError) {
      setError(oauthError)
      return
    }
    if (!code || !state) {
      setError('Missing authorization code or state parameter from Meta.')
      return
    }

    processedRef.current = true
    exchangeInstagramOAuthCode({
      workspaceId: activeWorkspace.id,
      code,
      state,
    })
      .then(async (account) => {
        await refreshWorkspaces()
        selectWorkspace(account.workspace_id)
        await qc.invalidateQueries({ queryKey: ['instagram-accounts'] })
        toast({
          title: `Connected @${account.username}`,
          variant: 'success',
        })
        navigate(consumeInstagramOAuthReturnPath('/accounts'), { replace: true })
      })
      .catch((err) => {
        setError(safeErrorMessage(err))
      })
  }, [
    activeWorkspace,
    navigate,
    params,
    qc,
    refreshWorkspaces,
    selectWorkspace,
    toast,
  ])

  return (
    <div className="flex min-h-[60vh] items-center justify-center p-6">
      <Card className="w-full max-w-md">
        <CardHeader>
          <CardTitle className="text-base">
            {error ? 'Instagram Connection Failed' : 'Connecting Instagram Account'}
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {error ? (
            <>
              <div className="flex items-start gap-2 rounded-md border border-destructive/30 bg-destructive/5 p-3 text-xs text-destructive">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{error}</span>
              </div>
              <Button variant="outline" onClick={() => navigate('/accounts')}>
                Back to Instagram Accounts
              </Button>
            </>
          ) : (
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>Exchanging authorization code for long-lived token...</span>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
