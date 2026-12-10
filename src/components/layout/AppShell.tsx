import * as React from 'react'
import { NavLink, Outlet, useNavigate } from 'react-router-dom'
import {
  Activity,
  BarChart3,
  Bot,
  Check,
  ChevronsUpDown,
  GitBranch,
  Inbox,
  Instagram,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  Plus,
  Settings,
  Sun,
  Users,
  X,
  Zap,
} from 'lucide-react'
import { useAuth } from '@/app/providers/AuthProvider'
import { useTheme } from '@/app/providers/ThemeProvider'
import { useWorkspace } from '@/app/providers/WorkspaceProvider'
import { cn, safeErrorMessage } from '@/lib/utils'
import { signOut } from '@/modules/auth/authService'
import { startInstagramOAuth } from '@/modules/instagram/instagramService'
import { Button } from '@/components/ui/button'
import { Separator } from '@/components/ui/primitives'
import { useToast } from '@/components/ui/toaster'

const NAV_ITEMS = [
  { to: '/', label: 'Overview', icon: LayoutDashboard, end: true },
  { to: '/automations', label: 'Automations', icon: Zap },
  { to: '/builder', label: 'Workflow Builder', icon: GitBranch },
  { to: '/inbox', label: 'Inbox', icon: Inbox },
  { to: '/contacts', label: 'Contacts', icon: Users },
  { to: '/analytics', label: 'Analytics', icon: BarChart3 },
  { to: '/accounts', label: 'Instagram Accounts', icon: Instagram },
  { to: '/ai', label: 'AI Assistant', icon: Bot },
  { to: '/settings', label: 'Settings', icon: Settings },
]

export function AppShell() {
  const { user, profile } = useAuth()
  const {
    workspaces,
    activeWorkspace,
    activeRole,
    canAdmin,
    selectWorkspace,
  } = useWorkspace()
  const { theme, toggleTheme } = useTheme()
  const { toast } = useToast()
  const navigate = useNavigate()

  const [mobileOpen, setMobileOpen] = React.useState(false)
  const [wsMenuOpen, setWsMenuOpen] = React.useState(false)
  const [connectingIg, setConnectingIg] = React.useState(false)

  const handleSignOut = async () => {
    try {
      await signOut()
      navigate('/login')
    } catch (err) {
      toast({
        title: 'Failed to sign out',
        description: safeErrorMessage(err),
        variant: 'error',
      })
    }
  }

  const handleConnectNewInstagram = async () => {
    if (!activeWorkspace) return
    setConnectingIg(true)
    setWsMenuOpen(false)
    try {
      const authorizeUrl = await startInstagramOAuth(activeWorkspace.id)
      window.location.href = authorizeUrl
    } catch (err) {
      toast({
        title: 'Instagram OAuth not ready',
        description: safeErrorMessage(err),
        variant: 'error',
      })
      setConnectingIg(false)
    }
  }

  const sidebarContent = (
    <div className="flex h-full flex-col">
      {/* Brand */}
      <div className="flex h-14 items-center justify-between border-b px-4">
        <div className="flex items-center gap-2">
          <div className="flex h-7 w-7 items-center justify-center rounded-md bg-primary text-primary-foreground">
            <Activity className="h-4 w-4" />
          </div>
          <span className="text-sm font-semibold tracking-tight">SocialFlow</span>
        </div>
      </div>

      {/* Instagram Account / Workspace Switcher */}
      <div className="relative border-b p-3">
        <button
          type="button"
          onClick={() => setWsMenuOpen((o) => !o)}
          className="flex w-full items-center justify-between rounded-md border bg-background px-2.5 py-2 text-left text-xs transition-colors hover:bg-accent"
        >
          <div className="min-w-0">
            <p className="truncate font-medium">
              {activeWorkspace?.name ?? 'Select account'}
            </p>
            <p className="truncate text-[11px] capitalize text-muted-foreground">
              {activeRole ?? 'member'} · {activeWorkspace?.plan_tier ?? 'free'}
            </p>
          </div>
          <ChevronsUpDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
        </button>

        {wsMenuOpen ? (
          <div className="absolute left-3 right-3 top-[60px] z-40 rounded-md border bg-popover p-1 shadow-md">
            <div className="max-h-48 overflow-y-auto">
              {workspaces.map((ws) => (
                <button
                  key={ws.id}
                  type="button"
                  onClick={() => {
                    selectWorkspace(ws.id)
                    setWsMenuOpen(false)
                  }}
                  className="flex w-full items-center justify-between rounded-sm px-2 py-1.5 text-left text-xs hover:bg-accent"
                >
                  <span className="truncate">{ws.name}</span>
                  {ws.id === activeWorkspace?.id ? (
                    <Check className="h-3.5 w-3.5 shrink-0" />
                  ) : null}
                </button>
              ))}
            </div>
            {canAdmin ? (
              <>
                <Separator className="my-1" />
                <button
                  type="button"
                  disabled={connectingIg}
                  onClick={handleConnectNewInstagram}
                  className="flex w-full items-center gap-1.5 rounded-sm px-2 py-1.5 text-left text-xs font-medium text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-50"
                >
                  <Plus className="h-3.5 w-3.5" />
                  {connectingIg ? 'Connecting...' : 'Connect Instagram Account'}
                </button>
              </>
            ) : null}
          </div>
        ) : null}
      </div>

      {/* Navigation */}
      <nav className="flex-1 space-y-0.5 overflow-y-auto px-2.5 py-3">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              onClick={() => setMobileOpen(false)}
              className={({ isActive }) =>
                cn(
                  'flex items-center gap-2.5 rounded-md px-2.5 py-2 text-xs font-medium transition-colors',
                  isActive
                    ? 'bg-secondary text-foreground'
                    : 'text-muted-foreground hover:bg-accent/60 hover:text-foreground',
                )
              }
            >
              <Icon className="h-4 w-4 shrink-0" />
              <span>{item.label}</span>
            </NavLink>
          )
        })}
      </nav>

      {/* Footer */}
      <div className="border-t p-3">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="truncate text-xs font-medium">
              {profile?.full_name || user?.email || 'User'}
            </p>
            <p className="truncate text-[11px] text-muted-foreground">
              {user?.email}
            </p>
          </div>
          <div className="flex items-center gap-1">
            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8"
              onClick={toggleTheme}
              title={`Switch to ${theme === 'light' ? 'dark' : 'light'} mode`}
            >
              {theme === 'light' ? (
                <Moon className="h-3.5 w-3.5" />
              ) : (
                <Sun className="h-3.5 w-3.5" />
              )}
            </Button>
            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8"
              onClick={handleSignOut}
              title="Sign out"
            >
              <LogOut className="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>
      </div>
    </div>
  )

  return (
    <div className="flex min-h-screen bg-background text-foreground">
      {/* Desktop Sidebar */}
      <aside className="hidden w-60 shrink-0 border-r bg-card md:block">
        <div className="sticky top-0 h-screen">{sidebarContent}</div>
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen ? (
        <div className="fixed inset-0 z-50 flex md:hidden">
          <div
            className="fixed inset-0 bg-black/40"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="relative z-10 w-64 border-r bg-card">
            <button
              type="button"
              onClick={() => setMobileOpen(false)}
              className="absolute right-3 top-3.5 rounded p-1 text-muted-foreground hover:bg-accent"
            >
              <X className="h-4 w-4" />
            </button>
            {sidebarContent}
          </aside>
        </div>
      ) : null}

      {/* Main Content */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 items-center justify-between border-b bg-card/50 px-4 md:hidden">
          <button
            type="button"
            onClick={() => setMobileOpen(true)}
            className="rounded-md p-1.5 hover:bg-accent"
          >
            <Menu className="h-5 w-5" />
          </button>
          <span className="text-sm font-semibold">SocialFlow</span>
          <Button variant="ghost" size="icon" onClick={toggleTheme}>
            {theme === 'light' ? (
              <Moon className="h-4 w-4" />
            ) : (
              <Sun className="h-4 w-4" />
            )}
          </Button>
        </header>

        <main className="flex-1 p-4 md:p-6 lg:p-8">
          <div className="mx-auto max-w-7xl">
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  )
}
