import * as React from 'react'
import {
  Link,
  NavLink,
  Outlet,
  useLocation,
  useNavigate,
} from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import {
  Activity,
  ArrowUpRight,
  BarChart3,
  Bot,
  Check,
  ChevronDown,
  GitBranch,
  Github,
  Home,
  Inbox,
  Instagram,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Settings,
  ShieldCheck,
  Users,
  X,
  Zap,
} from 'lucide-react'
import { useAuth } from '@/app/providers/AuthProvider'
import { useWorkspace } from '@/app/providers/WorkspaceProvider'
import { GITHUB_REPO_URL } from '@/lib/env'
import { cn, safeErrorMessage } from '@/lib/utils'
import { signOut } from '@/modules/auth/authService'
import {
  listInstagramAccounts,
  startInstagramOAuth,
} from '@/modules/instagram/instagramService'
import { listConversations } from '@/modules/messaging/messagingService'
import { fetchUserDmQuota } from '@/modules/workspaces/workspaceService'
import { Separator } from '@/components/ui/primitives'
import { useToast } from '@/components/ui/toaster'

const NAV_ITEMS = [
  { to: '/', label: 'Home', title: 'Overview', icon: Home, end: true },
  { to: '/automations', label: 'Automations', title: 'Automations', icon: Zap },
  {
    to: '/builder',
    label: 'Workflow Builder',
    title: 'Workflow Builder',
    icon: GitBranch,
  },
  { to: '/inbox', label: 'Inbox', title: 'Inbox', icon: Inbox },
  { to: '/contacts', label: 'Contacts', title: 'Contacts', icon: Users },
  { to: '/analytics', label: 'Analytics', title: 'Analytics', icon: BarChart3 },
  { to: '/ai', label: 'AI Assistant', title: 'AI Assistant', icon: Bot },
  {
    to: '/accounts',
    label: 'Instagram Accounts',
    title: 'Instagram Accounts',
    icon: Instagram,
  },
  { to: '/settings', label: 'Settings', title: 'Settings', icon: Settings },
]

function resolvePageTitle(pathname: string): string {
  if (pathname === '/') return 'Home'
  if (pathname === '/automations/new') return 'New Automation'
  if (pathname.startsWith('/automations/')) return 'Edit Automation'
  if (pathname.startsWith('/builder')) return 'Workflow Builder'
  const match = NAV_ITEMS.find((item) => item.to !== '/' && pathname.startsWith(item.to))
  return match?.title ?? 'SocialFlow'
}

export function AppShell() {
  const { user, profile } = useAuth()
  const {
    workspaces,
    activeWorkspace,
    activeRole,
    canAdmin,
    selectWorkspace,
  } = useWorkspace()
  const { toast } = useToast()
  const navigate = useNavigate()
  const location = useLocation()

  const [mobileOpen, setMobileOpen] = React.useState(false)
  const [collapsed, setCollapsed] = React.useState(false)
  const [wsMenuOpen, setWsMenuOpen] = React.useState(false)
  const [profileMenuOpen, setProfileMenuOpen] = React.useState(false)
  const [connectingIg, setConnectingIg] = React.useState(false)
  const profileMenuRef = React.useRef<HTMLDivElement | null>(null)

  React.useEffect(() => {
    setProfileMenuOpen(false)
    setWsMenuOpen(false)
  }, [location.pathname])

  React.useEffect(() => {
    if (!profileMenuOpen) return
    const onPointerDown = (e: MouseEvent) => {
      if (
        profileMenuRef.current &&
        !profileMenuRef.current.contains(e.target as Node)
      ) {
        setProfileMenuOpen(false)
      }
    }
    document.addEventListener('mousedown', onPointerDown)
    return () => document.removeEventListener('mousedown', onPointerDown)
  }, [profileMenuOpen])

  const userDisplayName = profile?.full_name || user?.email || 'Account'
  const userInitial = userDisplayName.trim().slice(0, 1).toUpperCase() || 'U'

  const accountsQuery = useQuery({
    queryKey: ['instagram-accounts', activeWorkspace?.id],
    queryFn: () => listInstagramAccounts(activeWorkspace!.id),
    enabled: Boolean(activeWorkspace?.id),
  })

  const conversationsQuery = useQuery({
    queryKey: ['conversations', activeWorkspace?.id],
    queryFn: () => listConversations(activeWorkspace!.id),
    enabled: Boolean(activeWorkspace?.id),
  })

  const quotaQuery = useQuery({
    queryKey: ['user-dm-quota', user?.id],
    queryFn: () => fetchUserDmQuota(user!.id),
    enabled: Boolean(user?.id),
  })

  const dmsSent = quotaQuery.data?.dms_sent ?? 0
  const dmLimit = quotaQuery.data?.dm_limit ?? 100
  const quotaPct = dmLimit > 0 ? Math.min(100, Math.round((dmsSent / dmLimit) * 100)) : 100
  const quotaExhausted = dmsSent >= dmLimit

  const activeAccount = React.useMemo(
    () =>
      (accountsQuery.data ?? []).find((a) => a.status !== 'disconnected') ?? null,
    [accountsQuery.data],
  )

  const unreadCount = React.useMemo(
    () =>
      (conversationsQuery.data ?? []).reduce(
        (sum, conv) => sum + Number(conv.unread_count ?? 0),
        0,
      ),
    [conversationsQuery.data],
  )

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

  const pageTitle = resolvePageTitle(location.pathname)

  const renderSidebar = (isMobile = false) => {
    const isCompact = !isMobile && collapsed

    return (
      <div className="flex h-full flex-col bg-[#101014]">
        {/* Brand Header */}
        <div
          className={cn(
            'flex h-14 items-center px-3.5',
            isCompact ? 'justify-center' : 'justify-between',
          )}
        >
          {!isCompact ? (
            <Link to="/" className="flex items-center gap-2.5">
              <div className="flex h-7 w-7 items-center justify-center rounded-full bg-white text-zinc-950 shadow-xs">
                <Activity className="h-4 w-4" />
              </div>
              <span className="text-[15px] font-semibold tracking-tight text-white">
                SocialFlow
              </span>
            </Link>
          ) : null}

          {!isMobile ? (
            <button
              type="button"
              onClick={() => setCollapsed((c) => !c)}
              className="rounded-lg p-1.5 text-zinc-400 transition-colors hover:bg-white/[0.06] hover:text-white"
              title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            >
              {collapsed ? (
                <PanelLeftOpen className="h-4 w-4" />
              ) : (
                <PanelLeftClose className="h-4 w-4" />
              )}
            </button>
          ) : null}
        </div>

        {/* Instagram Account / Workspace Card */}
        {!isCompact ? (
          <div className="relative px-3 pb-3">
            <button
              type="button"
              onClick={() => setWsMenuOpen((o) => !o)}
              className="flex w-full items-center justify-between gap-2.5 rounded-xl border border-white/[0.08] bg-[#16161b] px-2.5 py-2 text-left transition-colors hover:border-white/[0.15] hover:bg-[#1b1b22]"
            >
              <div className="flex min-w-0 items-center gap-2.5">
                <div className="relative shrink-0">
                  {activeAccount?.profile_picture_url ? (
                    <img
                      src={activeAccount.profile_picture_url}
                      alt={activeAccount.username}
                      className="h-8 w-8 rounded-full border border-white/10 object-cover"
                    />
                  ) : (
                    <div className="flex h-8 w-8 items-center justify-center rounded-full border border-white/10 bg-white/[0.07] text-xs font-semibold text-white">
                      {(activeWorkspace?.name ?? 'S').slice(0, 1).toUpperCase()}
                    </div>
                  )}
                  <span className="absolute -bottom-0.5 -right-0.5 flex h-3.5 w-3.5 items-center justify-center rounded-full bg-gradient-to-tr from-amber-500 via-rose-500 to-violet-600 ring-2 ring-[#16161b]">
                    <Instagram className="h-2 w-2 text-white" />
                  </span>
                </div>
                <div className="min-w-0">
                  <p className="truncate text-xs font-semibold text-white">
                    {activeAccount?.name || activeWorkspace?.name || 'Select account'}
                  </p>
                  <p className="truncate text-[11px] text-zinc-400">
                    {activeAccount?.username
                      ? `@${activeAccount.username}`
                      : `${activeRole ?? 'member'} workspace`}
                  </p>
                </div>
              </div>
              <ChevronDown className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
            </button>

            {wsMenuOpen ? (
              <div className="absolute left-3 right-3 top-[58px] z-40 rounded-xl border border-white/[0.1] bg-[#17171d] p-1.5 shadow-xl">
                <div className="max-h-48 space-y-0.5 overflow-y-auto">
                  {workspaces.map((ws) => (
                    <button
                      key={ws.id}
                      type="button"
                      onClick={() => {
                        selectWorkspace(ws.id)
                        setWsMenuOpen(false)
                      }}
                      className={cn(
                        'flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors',
                        ws.id === activeWorkspace?.id
                          ? 'bg-white/[0.09] text-white'
                          : 'text-zinc-300 hover:bg-white/[0.05] hover:text-white',
                      )}
                    >
                      <span className="truncate">{ws.name}</span>
                      {ws.id === activeWorkspace?.id ? (
                        <Check className="h-3.5 w-3.5 shrink-0 text-violet-400" />
                      ) : null}
                    </button>
                  ))}
                </div>
                {canAdmin ? (
                  <>
                    <Separator className="my-1.5 bg-white/[0.08]" />
                    <button
                      type="button"
                      disabled={connectingIg}
                      onClick={handleConnectNewInstagram}
                      className="flex w-full items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium text-violet-300 transition-colors hover:bg-violet-500/15 disabled:opacity-50"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      {connectingIg ? 'Connecting...' : 'Connect Instagram Account'}
                    </button>
                  </>
                ) : null}
              </div>
            ) : null}
          </div>
        ) : null}

        {/* Navigation Links */}
        <nav className="flex-1 space-y-0.5 overflow-y-auto px-2.5 py-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon
            const isInbox = item.to === '/inbox'
            const isAi = item.to === '/ai'
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                onClick={() => setMobileOpen(false)}
                title={isCompact ? item.label : undefined}
                className={({ isActive }) =>
                  cn(
                    'flex items-center rounded-lg py-2 text-[13px] font-medium transition-colors',
                    isCompact ? 'justify-center px-2' : 'justify-between px-2.5',
                    isActive
                      ? 'bg-white/[0.08] text-white shadow-[0_1px_0_0_rgba(255,255,255,0.04)_inset]'
                      : 'text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-100',
                  )
                }
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  <Icon
                    className={cn(
                      'h-4 w-4 shrink-0',
                      isAi && 'text-violet-400',
                    )}
                  />
                  {!isCompact ? (
                    <span className="truncate">{item.label}</span>
                  ) : null}
                </span>

                {!isCompact && isInbox && unreadCount > 0 ? (
                  <span className="rounded-full bg-sky-500 px-1.5 py-0.5 text-[10px] font-semibold leading-none text-white">
                    {unreadCount > 99 ? '99+' : unreadCount}
                  </span>
                ) : null}

                {!isCompact && isAi ? (
                  <span className="rounded border border-violet-500/30 bg-violet-500/15 px-1.5 py-0.5 text-[10px] font-semibold leading-none text-violet-300">
                    AI
                  </span>
                ) : null}
              </NavLink>
            )
          })}
        </nav>

        {/* Bottom Links, Open-Source Quota & User Footer */}
        {!isCompact ? (
          <div className="space-y-2.5 border-t border-white/[0.07] p-3">
            <a
              href={GITHUB_REPO_URL}
              target="_blank"
              rel="noreferrer"
              className="flex items-center justify-between rounded-lg px-2 py-1.5 text-xs font-medium text-zinc-300 transition-colors hover:bg-white/[0.05] hover:text-white"
            >
              <span className="flex items-center gap-2">
                <Github className="h-4 w-4 text-zinc-400" />
                Open Source
              </span>
              <span className="inline-flex items-center gap-0.5 text-[11px] text-zinc-500">
                GitHub
                <ArrowUpRight className="h-3 w-3" />
              </span>
            </a>

            {/* DM Quota Card */}
            <div className="relative overflow-hidden rounded-xl border border-white/[0.08] bg-[#141419] p-3">
              <div className="pointer-events-none absolute -right-6 -top-6 h-20 w-20 rounded-full bg-violet-600/20 blur-xl" />
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-white">Free tier</span>
                <span className="text-[11px] text-zinc-400">{quotaPct}% used</span>
              </div>
              <div className="mt-2 flex items-center justify-between text-xs">
                <span className="text-zinc-400">DMs used</span>
                <span className="font-semibold tabular-nums text-white">
                  {dmsSent.toLocaleString()} / {dmLimit.toLocaleString()}
                </span>
              </div>
              <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-white/[0.08]">
                <div
                  className={cn(
                    'h-full rounded-full transition-all',
                    quotaExhausted
                      ? 'bg-rose-500'
                      : 'bg-gradient-to-r from-violet-500 to-purple-400',
                  )}
                  style={{ width: `${Math.min(100, quotaPct)}%` }}
                />
              </div>
              <a
                href={GITHUB_REPO_URL}
                target="_blank"
                rel="noreferrer"
                className="mt-3 flex w-full items-center justify-center gap-1.5 rounded-lg bg-white px-3 py-1.5 text-xs font-semibold text-zinc-950 transition-colors hover:bg-zinc-200"
              >
                Self-host on GitHub
                <ArrowUpRight className="h-3.5 w-3.5" />
              </a>
            </div>

            <div className="flex items-center justify-between px-1 text-[11px] text-zinc-500">
              <Link
                to="/privacy"
                className="transition-colors hover:text-zinc-300"
              >
                Privacy
              </Link>
              <Link
                to="/data-deletion"
                className="transition-colors hover:text-zinc-300"
              >
                Data Deletion
              </Link>
              <span className="inline-flex items-center gap-1 text-emerald-400/90">
                <ShieldCheck className="h-3 w-3" />
                Meta API
              </span>
            </div>
          </div>
        ) : (
          <div className="flex flex-col items-center border-t border-white/[0.07] p-2.5">
            <a
              href={GITHUB_REPO_URL}
              target="_blank"
              rel="noreferrer"
              title="Open Source on GitHub"
              className="flex h-8 w-8 items-center justify-center rounded-lg text-zinc-400 transition-colors hover:bg-white/[0.06] hover:text-white"
            >
              <Github className="h-4 w-4" />
            </a>
          </div>
        )}
      </div>
    )
  }

  return (
    <div className="flex min-h-screen bg-background text-foreground">
      {/* Desktop Sidebar */}
      <aside
        className={cn(
          'hidden shrink-0 border-r border-white/[0.07] transition-[width] duration-200 md:block',
          collapsed ? 'w-16' : 'w-60',
        )}
      >
        <div className="sticky top-0 h-screen">{renderSidebar(false)}</div>
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen ? (
        <div className="fixed inset-0 z-50 flex md:hidden">
          <div
            className="fixed inset-0 bg-black/70 backdrop-blur-xs"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="relative z-10 w-64 border-r border-white/[0.08]">
            <button
              type="button"
              onClick={() => setMobileOpen(false)}
              className="absolute right-3 top-3.5 rounded-lg p-1 text-zinc-400 hover:bg-white/[0.06] hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
            {renderSidebar(true)}
          </aside>
        </div>
      ) : null}

      {/* Main Content */}
      <div className="flex min-w-0 flex-1 flex-col bg-[#0a0a0d]">
        {/* Top Bar */}
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-white/[0.07] bg-[#0a0a0d]/95 px-4 backdrop-blur md:px-8">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="rounded-lg p-1.5 text-zinc-400 hover:bg-white/[0.06] hover:text-white md:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>
            <span className="text-sm font-medium text-zinc-100">{pageTitle}</span>
          </div>

          <div className="flex items-center gap-2.5">
            {/* Top-Right User Profile Avatar Menu */}
            <div ref={profileMenuRef} className="relative">
              <button
                type="button"
                onClick={() => setProfileMenuOpen((o) => !o)}
                aria-label="Account menu"
                className="flex h-8 w-8 items-center justify-center overflow-hidden rounded-full border border-white/[0.14] bg-[#16161c] text-xs font-semibold text-white transition-colors hover:border-white/[0.28]"
              >
                {profile?.avatar_url ? (
                  <img
                    src={profile.avatar_url}
                    alt={userDisplayName}
                    className="h-full w-full object-cover"
                    referrerPolicy="no-referrer"
                  />
                ) : (
                  <span>{userInitial}</span>
                )}
              </button>

              {profileMenuOpen ? (
                <div className="absolute right-0 top-10 z-50 w-56 rounded-xl border border-white/[0.1] bg-[#16161c] p-1.5 shadow-2xl">
                  <div className="px-2.5 py-2">
                    <p className="truncate text-xs font-semibold text-white">
                      {userDisplayName}
                    </p>
                    <p className="truncate text-[11px] text-zinc-400">
                      {user?.email}
                    </p>
                  </div>
                  <Separator className="my-1 bg-white/[0.08]" />
                  <Link
                    to="/settings"
                    onClick={() => setProfileMenuOpen(false)}
                    className="flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs text-zinc-300 transition-colors hover:bg-white/[0.06] hover:text-white"
                  >
                    <Settings className="h-3.5 w-3.5 text-zinc-400" />
                    Settings
                  </Link>
                  <button
                    type="button"
                    onClick={handleSignOut}
                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs text-rose-300 transition-colors hover:bg-rose-500/10 hover:text-rose-200"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    Sign out
                  </button>
                </div>
              ) : null}
            </div>
          </div>
        </header>

        <main className="flex-1 px-4 py-6 md:px-8 md:py-7">
          <div className="mx-auto max-w-6xl">
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  )
}
