import * as React from 'react'
import { useLocation } from 'react-router-dom'
import { Instagram, Loader2 } from 'lucide-react'
import { useWorkspace } from '@/app/providers/WorkspaceProvider'
import { safeErrorMessage } from '@/lib/utils'
import { startInstagramOAuth } from '@/modules/instagram/instagramService'
import { Button, type ButtonProps } from '@/components/ui/button'
import { useToast } from '@/components/ui/toaster'

interface ConnectInstagramButtonProps extends Omit<ButtonProps, 'onClick'> {
  label?: string
  returnTo?: string
}

export function ConnectInstagramButton({
  label = 'Connect Instagram Account',
  returnTo,
  disabled,
  size = 'sm',
  ...props
}: ConnectInstagramButtonProps) {
  const { activeWorkspace, canAdmin } = useWorkspace()
  const { toast } = useToast()
  const location = useLocation()
  const [connecting, setConnecting] = React.useState(false)

  if (!canAdmin) return null

  const handleConnect = async () => {
    if (!activeWorkspace) return
    setConnecting(true)
    try {
      const authorizeUrl = await startInstagramOAuth(
        activeWorkspace.id,
        returnTo ?? location.pathname,
      )
      window.location.href = authorizeUrl
    } catch (err) {
      toast({
        title: 'Instagram OAuth not ready',
        description: safeErrorMessage(err),
        variant: 'error',
      })
      setConnecting(false)
    }
  }

  return (
    <Button
      type="button"
      size={size}
      disabled={disabled || connecting || !activeWorkspace}
      onClick={handleConnect}
      {...props}
    >
      {connecting ? (
        <Loader2 className="h-3.5 w-3.5 animate-spin" />
      ) : (
        <Instagram className="h-3.5 w-3.5" />
      )}
      <span>{connecting ? 'Redirecting to Instagram...' : label}</span>
    </Button>
  )
}
