import * as React from 'react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { QueryClientProvider } from '@tanstack/react-query'
import { Loader2 } from 'lucide-react'
import { queryClient } from '@/lib/queryClient'
import { ThemeProvider } from '@/app/providers/ThemeProvider'
import { AuthProvider } from '@/app/providers/AuthProvider'
import { WorkspaceProvider } from '@/app/providers/WorkspaceProvider'
import { ProtectedRoute } from '@/app/routes/ProtectedRoute'
import { AppShell } from '@/components/layout/AppShell'
import { ToastProvider } from '@/components/ui/toaster'
import { LoginPage } from '@/pages/auth/LoginPage'

const OverviewPage = React.lazy(() =>
  import('@/pages/dashboard/OverviewPage').then((m) => ({
    default: m.OverviewPage,
  })),
)
const AutomationsPage = React.lazy(() =>
  import('@/pages/automations/AutomationsPage').then((m) => ({
    default: m.AutomationsPage,
  })),
)
const AutomationEditorPage = React.lazy(() =>
  import('@/pages/automations/AutomationEditorPage').then((m) => ({
    default: m.AutomationEditorPage,
  })),
)
const WorkflowBuilderPage = React.lazy(() =>
  import('@/pages/automations/WorkflowBuilderPage').then((m) => ({
    default: m.WorkflowBuilderPage,
  })),
)
const InboxPage = React.lazy(() =>
  import('@/pages/inbox/InboxPage').then((m) => ({ default: m.InboxPage })),
)
const ContactsPage = React.lazy(() =>
  import('@/pages/contacts/ContactsPage').then((m) => ({
    default: m.ContactsPage,
  })),
)
const AnalyticsPage = React.lazy(() =>
  import('@/pages/analytics/AnalyticsPage').then((m) => ({
    default: m.AnalyticsPage,
  })),
)
const InstagramAccountsPage = React.lazy(() =>
  import('@/pages/settings/InstagramAccountsPage').then((m) => ({
    default: m.InstagramAccountsPage,
  })),
)
const AiAssistantPage = React.lazy(() =>
  import('@/pages/settings/AiAssistantPage').then((m) => ({
    default: m.AiAssistantPage,
  })),
)
const SettingsPage = React.lazy(() =>
  import('@/pages/settings/SettingsPage').then((m) => ({
    default: m.SettingsPage,
  })),
)
const InstagramOAuthCallbackPage = React.lazy(() =>
  import('@/pages/oauth/InstagramOAuthCallbackPage').then((m) => ({
    default: m.InstagramOAuthCallbackPage,
  })),
)
const PrivacyPolicyPage = React.lazy(() =>
  import('@/pages/legal/PrivacyPage').then((m) => ({
    default: m.PrivacyPolicyPage,
  })),
)
const DataDeletionPage = React.lazy(() =>
  import('@/pages/legal/PrivacyPage').then((m) => ({
    default: m.DataDeletionPage,
  })),
)

function PageFallback() {
  return (
    <div className="flex min-h-[40vh] items-center justify-center">
      <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
    </div>
  )
}

export function App() {
  return (
    <ThemeProvider>
      <QueryClientProvider client={queryClient}>
        <ToastProvider>
          <AuthProvider>
            <WorkspaceProvider>
              <BrowserRouter>
                <React.Suspense fallback={<PageFallback />}>
                  <Routes>
                    {/* Public Auth & Compliance Routes */}
                    <Route path="/login" element={<LoginPage />} />
                    <Route path="/privacy" element={<PrivacyPolicyPage />} />
                    <Route path="/data-deletion" element={<DataDeletionPage />} />
                    <Route path="/register" element={<Navigate to="/login" replace />} />
                    <Route path="/forgot-password" element={<Navigate to="/login" replace />} />
                    <Route path="/reset-password" element={<Navigate to="/login" replace />} />

                    {/* Protected Workspace Routes */}
                    <Route element={<ProtectedRoute />}>
                      <Route element={<AppShell />}>
                        <Route path="/" element={<OverviewPage />} />
                        <Route path="/automations" element={<AutomationsPage />} />
                        <Route
                          path="/automations/new"
                          element={<AutomationEditorPage />}
                        />
                        <Route
                          path="/automations/:automationId"
                          element={<AutomationEditorPage />}
                        />
                        <Route path="/builder" element={<WorkflowBuilderPage />} />
                        <Route
                          path="/builder/:automationId"
                          element={<WorkflowBuilderPage />}
                        />
                        <Route path="/inbox" element={<InboxPage />} />
                        <Route path="/contacts" element={<ContactsPage />} />
                        <Route path="/analytics" element={<AnalyticsPage />} />
                        <Route path="/accounts" element={<InstagramAccountsPage />} />
                        <Route path="/ai" element={<AiAssistantPage />} />
                        <Route path="/settings" element={<SettingsPage />} />
                        <Route
                          path="/oauth/instagram/callback"
                          element={<InstagramOAuthCallbackPage />}
                        />
                      </Route>
                    </Route>

                    <Route path="*" element={<Navigate to="/" replace />} />
                  </Routes>
                </React.Suspense>
              </BrowserRouter>
            </WorkspaceProvider>
          </AuthProvider>
        </ToastProvider>
      </QueryClientProvider>
    </ThemeProvider>
  )
}

export default App
