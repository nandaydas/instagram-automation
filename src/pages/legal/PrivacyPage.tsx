import { Link } from 'react-router-dom'
import { Activity } from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'

export function PrivacyPolicyPage() {
  return (
    <div className="mx-auto max-w-3xl space-y-6 px-4 py-10">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <div className="flex h-7 w-7 items-center justify-center rounded-md bg-primary text-primary-foreground">
            <Activity className="h-4 w-4" />
          </div>
          <span className="text-sm font-semibold">SocialFlow</span>
        </div>
        <Link to="/login" className="text-xs text-muted-foreground underline">
          Back to Sign In
        </Link>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-lg">Privacy Policy</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4 text-xs leading-relaxed text-muted-foreground">
          <p>
            SocialFlow collects and processes only the account, comment, direct
            message, and profile information explicitly authorized by workspace
            administrators through official Meta APIs and Google Sign-In.
          </p>
          <p>
            OAuth access tokens are encrypted at rest using AES-256-GCM and are
            isolated from browser clients. Data is strictly scoped per workspace
            using PostgreSQL Row Level Security.
          </p>
          <p>
            You may disconnect your Instagram Professional account or request
            deletion of workspace data at any time from Settings or via our Data
            Deletion instructions.
          </p>
        </CardContent>
      </Card>
    </div>
  )
}

export function DataDeletionPage() {
  return (
    <div className="mx-auto max-w-3xl space-y-6 px-4 py-10">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <div className="flex h-7 w-7 items-center justify-center rounded-md bg-primary text-primary-foreground">
            <Activity className="h-4 w-4" />
          </div>
          <span className="text-sm font-semibold">SocialFlow</span>
        </div>
        <Link to="/login" className="text-xs text-muted-foreground underline">
          Back to Sign In
        </Link>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-lg">User Data Deletion Instructions</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4 text-xs leading-relaxed text-muted-foreground">
          <p>
            To remove your Instagram connection and delete stored tokens from
            SocialFlow:
          </p>
          <ol className="list-decimal space-y-1.5 pl-5">
            <li>Sign in to SocialFlow and open <strong>Instagram Accounts</strong>.</li>
            <li>Click <strong>Disconnect</strong> on the connected account — this immediately deletes the encrypted access token from our database.</li>
            <li>To remove your entire workspace and associated contacts/messages, open <strong>Settings</strong> or contact your workspace owner to delete the workspace.</li>
          </ol>
        </CardContent>
      </Card>
    </div>
  )
}
