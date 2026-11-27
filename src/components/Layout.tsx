import { useState, useRef, useEffect, useCallback, useMemo, Suspense } from 'react';
import { useSettings } from '../hooks/useSettings';
import { NavLink, Outlet, useNavigate, useLocation } from 'react-router-dom';
import {
  Database,
  Upload,
  Clock,
  BarChart3,
  SquarePen,
  LogOut,
  Menu,
  X,
  UserCircle,
  ChevronUp,
  Settings,
  Bookmark,
  Search,
  BrainCircuit,
  ChevronsUp,
  PanelLeftClose,
  PanelLeftOpen,
  HelpCircle,
  FileCode2,
  LayoutDashboard,
  Clock3,
  BadgeCheck,
  Home,
  Command,
  ChevronDown,
  MoreHorizontal,
  Users,
  ShieldCheck,
  KeyRound,
} from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { useHealthCheck } from '@/hooks/useHealthCheck';
import { useRecentSessions } from '@/hooks/useRecentSessions';
import ModelSwitcher from './ModelSwitcher';
import ThemeSwitcher from './ThemeSwitcher';
import ProfileModal from './ProfileModal';
import UsageModal from './UsageModal';
import SettingsModal from './SettingsModal';
import ShortcutOverlay from './ShortcutOverlay';
import OnboardingChecklist from './OnboardingChecklist';
import { useCommandPalette } from '@/context/CommandPaletteContext';
import BrandMark from './BrandMark';
import PageTransition from '@/motion/PageTransition';
import { useInvitations, useInvitationToasts } from '@/hooks/useInvitations';
import { Tooltip, TooltipTrigger, TooltipContent } from '@/components/ui/tooltip';
import { adminGetSetupStatus, getNotificationPrefs, type SessionListResponse } from '../api/client';
import { setInAppNotificationsEnabled } from './ui/toast';

/** A single session row as returned by the sessions list endpoint. */
type SessionSummary = SessionListResponse['sessions'][number];
import { useAuth } from '../context/AuthContext';
import { cn } from '@/lib/utils';

type NavItem = {
  to: string;
  end: boolean;
  icon: typeof Home;
  label: string;
  adminOnly?: boolean;
  /** Shown only while the one-time owner setup is pending (and to non-admins). */
  setupOnly?: boolean;
};

// Primary: always visible — the day-to-day workspace.
const primaryNavItems: NavItem[] = [
  { to: '/', end: true, icon: Home, label: 'Home' },
  { to: '/query', end: false, icon: Database, label: 'Query' },
  { to: '/schema', end: false, icon: Upload, label: 'Schema' },
  { to: '/history', end: false, icon: Clock, label: 'History' },
  { to: '/analytics', end: false, icon: BarChart3, label: 'Analytics' },
  { to: '/dashboards', end: false, icon: LayoutDashboard, label: 'Dashboards' },
];

// Secondary: tucked behind "More" — used less frequently.
const secondaryNavItems: NavItem[] = [
  { to: '/saved', end: false, icon: Bookmark, label: 'Saved' },
  { to: '/schedules', end: false, icon: Clock3, label: 'Schedules' },
  { to: '/metrics', end: false, icon: BadgeCheck, label: 'Metrics' },
  { to: '/templates', end: false, icon: FileCode2, label: 'Templates' },
  { to: '/team', end: false, icon: Users, label: 'Team' },
  { to: '/training', end: false, icon: BrainCircuit, label: 'Training', adminOnly: true },
  { to: '/admin', end: false, icon: ShieldCheck, label: 'Admin', adminOnly: true },
  { to: '/setup-admin', end: false, icon: KeyRound, label: 'Set up admin', setupOnly: true },
  { to: '/help', end: false, icon: HelpCircle, label: 'Help' },
];

const MORE_EXPANDED_KEY = 'nl2sql:nav-more-expanded';

const pageMeta: Record<string, { title: string; subtitle: string }> = {
  '/': { title: 'Home', subtitle: 'Your workspace at a glance' },
  '/query': { title: 'Query Studio', subtitle: 'Ask your database in plain English' },
  '/schema': { title: 'Schema', subtitle: 'Connections, ingestion & live sync' },
  '/history': { title: 'History', subtitle: 'Past sessions & conversations' },
  '/analytics': { title: 'Analytics', subtitle: 'Usage, accuracy & performance' },
  '/saved': { title: 'Saved Queries', subtitle: 'Your bookmarked SQL queries' },
  '/dashboards': { title: 'Dashboards', subtitle: 'Auto-charted views of your data' },
  '/schedules': { title: 'Scheduled Queries', subtitle: 'Recurring questions with email alerts' },
  '/metrics': { title: 'Metrics Catalog', subtitle: 'Governed business metrics for this connection' },
  '/templates': { title: 'Query Templates', subtitle: 'Parameterized SQL patterns' },
  '/training': { title: 'Model Training', subtitle: 'Fine-tune on your query history' },
  '/team': { title: 'Team', subtitle: 'Share connections, glossary and metrics with your team' },
  '/admin': { title: 'Admin', subtitle: 'Every account, chat and team on this workspace' },
  '/setup-admin': { title: 'Set up admin', subtitle: 'Claim the owner account for Vectrix' },
  '/help': { title: 'Help', subtitle: 'Documentation, shortcuts & FAQ' },
};

interface SessionGroup {
  label: string;
  sessions: SessionSummary[];
}

function groupByDate(sessions: SessionSummary[]): SessionGroup[] {
  const now = new Date();
  const todayMs = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const yesterdayMs = todayMs - 86_400_000;
  const weekMs = todayMs - 7 * 86_400_000;
  const monthMs = todayMs - 30 * 86_400_000;

  const buckets: Record<string, typeof sessions> = {
    'Today': [],
    'Yesterday': [],
    'Previous 7 days': [],
    'Previous 30 days': [],
    'Older': [],
  };

  for (const s of sessions) {
    const d = new Date(s.updated_at || s.created_at);
    const dayMs = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    if (dayMs >= todayMs) buckets['Today'].push(s);
    else if (dayMs >= yesterdayMs) buckets['Yesterday'].push(s);
    else if (d.getTime() >= weekMs) buckets['Previous 7 days'].push(s);
    else if (d.getTime() >= monthMs) buckets['Previous 30 days'].push(s);
    else buckets['Older'].push(s);
  }

  return Object.entries(buckets)
    .filter(([, items]) => items.length > 0)
    .map(([label, sessions]) => ({ label, sessions }));
}

const COLLAPSED_W = 64;
const DEFAULT_W = 260;
const MIN_W = 200;
const MAX_W = 420;

const Layout = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const { user, logout } = useAuth();
  // Only non-admins can need the one-time owner setup; admins never ask.
  const setupQ = useQuery({
    queryKey: ['admin-setup'],
    queryFn: adminGetSetupStatus,
    enabled: Boolean(user) && !user?.is_admin,
    staleTime: 5 * 60_000,
  });
  const setupPending = Boolean(setupQ.data?.needs_setup && setupQ.data.enabled) && !user?.is_admin;
  const { settings } = useSettings();

  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute('data-font-size', settings.font_size);
    root.setAttribute('data-density', settings.ui_density);
  }, [settings.font_size, settings.ui_density]);

  // Desktop: collapsed to icon strip
  const [collapsed, setCollapsed] = useState(false);
  // Desktop: resizable width
  const [sidebarWidth, setSidebarWidth] = useState(DEFAULT_W);
  const [isResizing, setIsResizing] = useState(false);
  // Mobile: overlay open
  const [mobileOpen, setMobileOpen] = useState(false);

  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [usageOpen, setUsageOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [chatSearch, setChatSearch] = useState('');
  const [showScrollTop, setShowScrollTop] = useState(false);
  const isOnSecondaryPage = secondaryNavItems.some((item) =>
    item.end ? location.pathname === item.to : location.pathname.startsWith(item.to),
  );
  const [moreExpanded, setMoreExpanded] = useState(
    () => isOnSecondaryPage || localStorage.getItem(MORE_EXPANDED_KEY) === '1',
  );

  const userMenuRef = useRef<HTMLDivElement>(null);
  const sessionsScrollRef = useRef<HTMLDivElement>(null);
  const isQueryPage = location.pathname === '/query';
  const { openPalette } = useCommandPalette();
  const { data: invitations } = useInvitations();
  const inviteCount = invitations?.length ?? 0;
  useInvitationToasts(invitations, user?.id);

  // Land on a secondary-nav page (e.g. a deep link to /training) → auto-reveal that group.
  useEffect(() => {
    if (isOnSecondaryPage) setMoreExpanded(true);
  }, [isOnSecondaryPage]);

  const toggleMoreExpanded = () => {
    setMoreExpanded((prev) => {
      const next = !prev;
      localStorage.setItem(MORE_EXPANDED_KEY, next ? '1' : '0');
      return next;
    });
  };

  // Close user menu on outside click
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (userMenuRef.current && !userMenuRef.current.contains(e.target as Node)) {
        setUserMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  // Cursor override while resizing
  useEffect(() => {
    if (isResizing) {
      document.body.style.cursor = 'col-resize';
      document.body.style.userSelect = 'none';
    } else {
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    }
    return () => {
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    };
  }, [isResizing]);

  // Close mobile sidebar on route change
  useEffect(() => {
    setMobileOpen(false);
  }, [location.pathname]);

  // Deep-link support: /settings redirects home with state so the popup opens
  // (settings is a modal now, not a page). Clear the flag so Back doesn't reopen.
  useEffect(() => {
    const st = location.state as { openSettings?: boolean } | null;
    if (st?.openSettings) {
      setSettingsOpen(true);
      navigate(location.pathname, { replace: true, state: {} });
    }
  }, [location.state, location.pathname, navigate]);

  // Global "Alt+N" → new chat (documented in Help). Ignored while typing.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.altKey && (e.key === 'n' || e.key === 'N')) {
        const target = e.target as HTMLElement | null;
        const tag = target?.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || target?.isContentEditable) return;
        e.preventDefault();
        navigate('/query', { state: { newChat: true } });
        setMobileOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [navigate]);

  const startResize = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault();
      const startX = e.clientX;
      const startW = sidebarWidth;
      setIsResizing(true);

      const onMove = (ev: MouseEvent) => {
        setSidebarWidth(Math.min(MAX_W, Math.max(MIN_W, startW + (ev.clientX - startX))));
      };
      const onUp = () => {
        setIsResizing(false);
        document.removeEventListener('mousemove', onMove);
        document.removeEventListener('mouseup', onUp);
      };
      document.addEventListener('mousemove', onMove);
      document.addEventListener('mouseup', onUp);
    },
    [sidebarWidth],
  );

  const { data: sessionsData } = useRecentSessions();
  const isHealthy = useHealthCheck();

  // Keep the toast layer in sync with the user's In-App Notifications preference.
  // Shares the ['notification-prefs'] cache key with the Settings panel, so
  // toggling it there updates this immediately.
  const { data: notifPrefs } = useQuery({
    queryKey: ['notification-prefs'],
    queryFn: getNotificationPrefs,
    enabled: !!user,
    retry: false,
    staleTime: 60_000,
  });
  useEffect(() => {
    setInAppNotificationsEnabled(notifPrefs?.in_app_enabled ?? true);
  }, [notifPrefs?.in_app_enabled]);

  const allSessions = sessionsData?.sessions ?? [];

  const filteredSessions = useMemo(
    () =>
      chatSearch.trim()
        ? allSessions.filter((s) => (s.title ?? '').toLowerCase().includes(chatSearch.toLowerCase()))
        : allSessions,
    [allSessions, chatSearch],
  );

  const sessionGroups = useMemo(() => groupByDate(filteredSessions), [filteredSessions]);

  const handleSessionClick = (session: { id: string }) => {
    navigate('/query', { state: { loadSessionId: session.id } });
    setMobileOpen(false);
  };

  const scrollSessionsToTop = () => {
    sessionsScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const meta = pageMeta[location.pathname] ?? { title: 'Vectrix', subtitle: 'Where natural language meets your schema.' };

  // Width: mobile open forces 288, collapsed forces 64, else variable
  const computedWidth = mobileOpen ? 288 : collapsed ? COLLAPSED_W : sidebarWidth;
  // Whether to render icon-only (collapsed) content — never on mobile overlay
  const isIconMode = collapsed && !mobileOpen;

  return (
    <div className="relative flex h-screen w-full overflow-hidden bg-background text-foreground">
      {/* Mobile overlay backdrop */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-30 bg-black/40 md:hidden"
          onClick={() => setMobileOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* ── SIDEBAR ──────────────────────────────────────────────────── */}
      <aside
        style={{ width: computedWidth, minWidth: computedWidth }}
        className={cn(
          'fixed inset-y-0 left-0 z-40 flex h-screen flex-col border-r border-border bg-card',
          'md:static',
          // Mobile: slide in/out
          mobileOpen ? 'translate-x-0' : '-translate-x-full md:translate-x-0',
          // Transition (skip during drag-resize to avoid lag)
          !isResizing ? 'transition-[transform,width] duration-200 ease-out' : 'transition-none',
        )}
      >
        {/* ── TOP (fixed) ─────────────────────────────────────── */}
        <div className="shrink-0">
          {/* Logo row — hidden when collapsed on desktop (expand lives in main header) */}
          {!isIconMode && (
            <div className="flex h-14 items-center justify-between px-4">
              <div className="flex items-center gap-2.5">
                <BrandMark className="h-6 w-6" />
                <p className="text-[15px] font-semibold tracking-tight text-foreground">Vectrix</p>
              </div>
              <div className="flex items-center gap-1">
                {/* Mobile close */}
                <button
                  onClick={() => setMobileOpen(false)}
                  className="rounded-md p-1.5 text-muted-foreground hover:bg-accent hover:text-foreground md:hidden"
                  aria-label="Close sidebar"
                >
                  <X className="h-4 w-4" />
                </button>
                {/* Desktop collapse */}
                <Tooltip>
                  <TooltipTrigger asChild>
                    <button
                      onClick={() => setCollapsed(true)}
                      className="hidden rounded-md p-1.5 text-muted-foreground hover:bg-accent hover:text-foreground transition-colors md:flex"
                      aria-label="Collapse sidebar"
                    >
                      <PanelLeftClose className="h-4 w-4" />
                    </button>
                  </TooltipTrigger>
                  <TooltipContent side="bottom">Collapse sidebar</TooltipContent>
                </Tooltip>
              </div>
            </div>
          )}

          {/* New Chat */}
          <div className={cn('px-3', isIconMode ? 'flex justify-center px-2 pt-3' : 'pt-1')}>
            {isIconMode ? (
              <button
                onClick={() => navigate('/query', { state: { newChat: true } })}
                title="New chat"
                className="flex h-9 w-9 items-center justify-center rounded-lg border border-border bg-card text-foreground shadow-[var(--shadow-sm)] transition-colors hover:bg-accent"
              >
                <SquarePen className="h-4 w-4" />
              </button>
            ) : (
              <button
                onClick={() => { navigate('/query', { state: { newChat: true } }); setMobileOpen(false); }}
                className="flex h-9 w-full items-center justify-between rounded-lg border border-border bg-card px-3 text-sm font-medium text-foreground shadow-[var(--shadow-sm)] transition-colors hover:bg-accent"
              >
                <span className="flex items-center gap-2">
                  <SquarePen className="h-4 w-4 text-muted-foreground" />
                  New chat
                </span>
                <kbd className="font-sans text-[11px] text-muted-foreground">Alt N</kbd>
              </button>
            )}
          </div>

          {/* Search */}
          <div className={cn('px-3 pt-2 pb-2', isIconMode ? 'flex justify-center px-2' : '')}>
            {isIconMode ? (
              <button
                title="Search chats"
                className="flex h-9 w-9 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
              >
                <Search className="h-4 w-4" />
              </button>
            ) : (
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                <input
                  type="text"
                  placeholder="Search chats…"
                  aria-label="Search chats"
                  value={chatSearch}
                  onChange={(e) => setChatSearch(e.target.value)}
                  className="h-8 w-full rounded-md border border-transparent bg-muted pl-8 pr-3 text-[13px] text-foreground placeholder:text-muted-foreground focus:border-primary focus:bg-card focus:outline-none focus:ring-3 focus:ring-primary/15"
                />
              </div>
            )}
          </div>
        </div>

        {/* ── MIDDLE (scrollable) ──────────────────────────────── */}
        <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
          {/* Scroll-to-top pill (floats above the scroll area) */}
          {showScrollTop && !isIconMode && (
            <div className="absolute top-0 left-0 right-0 z-10 flex justify-center pt-1.5 pb-1 bg-gradient-to-b from-card/90 to-transparent pointer-events-none">
              <button
                onClick={scrollSessionsToTop}
                className="pointer-events-auto flex items-center gap-1 rounded-full border border-border bg-card px-2.5 py-1 text-[11px] font-medium text-muted-foreground shadow-sm transition-colors hover:bg-foreground/5 hover:text-foreground"
              >
                <ChevronsUp className="h-3 w-3" />
                Scroll to top
              </button>
            </div>
          )}

          <div
            ref={sessionsScrollRef}
            onScroll={() => setShowScrollTop((sessionsScrollRef.current?.scrollTop ?? 0) > 80)}
            className="min-h-0 flex-1 overflow-y-auto custom-scrollbar"
          >
            {/* Nav items */}
            <nav className="px-2 py-1">
              <div className={cn('space-y-0.5', isIconMode && 'flex flex-col items-center gap-0.5')}>
                {primaryNavItems.map(({ to, end, icon: Icon, label }) => (
                  <NavLink
                    key={label}
                    to={to}
                    end={end}
                    onClick={() => setMobileOpen(false)}
                    title={isIconMode ? label : undefined}
                    className={({ isActive }) =>
                      cn(
                        'group relative flex items-center gap-2.5 rounded-md text-sm transition-colors',
                        isIconMode ? 'h-9 w-9 justify-center' : 'w-full px-2.5 py-1.5',
                        isActive
                          ? 'bg-accent font-medium text-foreground'
                          : 'text-muted-foreground hover:bg-accent/70 hover:text-foreground',
                      )
                    }
                  >
                    {({ isActive }) => (
                      <>
                        <Icon
                          className={cn(
                            'h-4 w-4 shrink-0',
                            isActive ? 'text-foreground' : 'text-muted-foreground group-hover:text-foreground',
                          )}
                        />
                        {!isIconMode && <span>{label}</span>}
                      </>
                    )}
                  </NavLink>
                ))}

                {/* "More" toggle — reveals less-frequently-used tools (icon mode: always shown, flat) */}
                {!isIconMode && (
                  <button
                    onClick={toggleMoreExpanded}
                    className="group flex w-full items-center gap-2.5 rounded-md px-2.5 py-1.5 text-sm text-muted-foreground transition-colors hover:bg-accent/70 hover:text-foreground"
                    aria-expanded={moreExpanded}
                  >
                    <MoreHorizontal className="h-4 w-4 shrink-0 text-muted-foreground group-hover:text-foreground" />
                    <span className="flex-1 text-left">More</span>
                    {!moreExpanded && inviteCount > 0 && (
                      <span
                        className="h-2 w-2 rounded-full bg-primary"
                        aria-label={`${inviteCount} pending invitation${inviteCount === 1 ? '' : 's'} on the Team page`}
                      />
                    )}
                    <ChevronDown
                      className={cn(
                        'h-3.5 w-3.5 shrink-0 text-muted-foreground transition-transform duration-150',
                        moreExpanded && 'rotate-180',
                      )}
                    />
                  </button>
                )}

                {(isIconMode || moreExpanded) &&
                  secondaryNavItems
                    .filter((item) => (item.adminOnly ? user?.is_admin : item.setupOnly ? setupPending : true))
                    .map(({ to, end, icon: Icon, label }) => (
                    <NavLink
                      key={label}
                      to={to}
                      end={end}
                      onClick={() => setMobileOpen(false)}
                      title={isIconMode ? label : undefined}
                      className={({ isActive }) =>
                        cn(
                          'group relative flex items-center gap-2.5 rounded-md text-sm transition-colors',
                          isIconMode ? 'h-9 w-9 justify-center' : 'w-full px-2.5 py-1.5',
                          isActive
                            ? 'bg-accent font-medium text-foreground'
                            : 'text-muted-foreground hover:bg-accent/70 hover:text-foreground',
                        )
                      }
                    >
                      {({ isActive }) => (
                        <>
                          <Icon
                            className={cn(
                              'h-4 w-4 shrink-0',
                              isActive ? 'text-foreground' : 'text-muted-foreground group-hover:text-foreground',
                            )}
                          />
                          {!isIconMode && <span className="flex-1">{label}</span>}
                          {to === '/team' && inviteCount > 0 && (
                            <span
                              className={cn(
                                'rounded-full bg-primary px-1.5 text-[11px] font-semibold leading-5 text-primary-foreground tabular-nums',
                                isIconMode && 'absolute -right-0.5 -top-0.5 px-1 leading-4',
                              )}
                              aria-label={`${inviteCount} pending invitation${inviteCount === 1 ? '' : 's'}`}
                            >
                              {inviteCount}
                            </span>
                          )}
                        </>
                      )}
                    </NavLink>
                  ))}
              </div>
            </nav>

            {/* Recent chats (hidden in icon mode) */}
            {!isIconMode && (
              <div className="px-2 pb-4">
                <div className="mx-2.5 mb-3 mt-2 h-px bg-border" />
                {sessionGroups.length === 0 ? (
                  <p className="px-2.5 py-2 text-[13px] text-muted-foreground">
                    {chatSearch.trim() ? `No chats matching "${chatSearch}"` : 'No recent chats'}
                  </p>
                ) : (
                  sessionGroups.map((group) => (
                    <div key={group.label} className="mb-4">
                      <p className="px-2.5 pb-1 text-xs font-medium text-muted-foreground">
                        {group.label}
                      </p>
                      <div className="space-y-0.5">
                        {group.sessions.map((session) => (
                          <button
                            key={session.id}
                            onClick={() => handleSessionClick(session)}
                            className="flex w-full cursor-pointer items-center rounded-md px-2.5 py-1.5 text-left text-[13px] text-foreground/80 transition-colors hover:bg-accent/70 hover:text-foreground"
                          >
                            <span className="truncate leading-snug">{session.title ?? 'New Chat'}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>
        </div>

        {/* ── BOTTOM (fixed) ──────────────────────────────────── */}
        <div className="shrink-0 border-t border-border">
          {/* Onboarding checklist (expanded only) */}
          {!isIconMode && <OnboardingChecklist />}

          {/* Theme switcher (expanded only) */}
          {!isIconMode && (
            <div className="px-3 py-2">
              <ThemeSwitcher />
            </div>
          )}

          {/* Profile / user menu */}
          <div ref={userMenuRef} className="relative p-2">
            {/* Popover menu */}
            {userMenuOpen && (
              <div className={cn(
                'absolute z-50 overflow-hidden rounded-lg border border-border bg-popover p-1 shadow-[var(--shadow-lg)] animate-slide-up',
                isIconMode
                  ? 'left-full bottom-0 ml-2 w-52'
                  : 'bottom-full left-2 right-2 mb-2',
              )}>
                <button
                  onClick={() => { setUserMenuOpen(false); setProfileOpen(true); }}
                  className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-1.5 text-sm text-foreground transition-colors hover:bg-accent"
                >
                  <UserCircle size={15} className="text-muted-foreground" />
                  Profile &amp; API Keys
                </button>
                <button
                  onClick={() => { setUserMenuOpen(false); setSettingsOpen(true); }}
                  className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-1.5 text-sm text-foreground transition-colors hover:bg-accent"
                >
                  <Settings size={15} className="text-muted-foreground" />
                  Settings
                </button>
                <button
                  onClick={() => { setUserMenuOpen(false); setUsageOpen(true); }}
                  className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-1.5 text-sm text-foreground transition-colors hover:bg-accent"
                >
                  <BarChart3 size={15} className="text-muted-foreground" />
                  Usage
                </button>
                <button
                  onClick={() => { setUserMenuOpen(false); navigate('/help'); }}
                  className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-1.5 text-sm text-foreground transition-colors hover:bg-accent"
                >
                  <HelpCircle size={15} className="text-muted-foreground" />
                  Help &amp; Docs
                </button>
                <div className="mx-1 my-1 h-px bg-border" />
                <button
                  id="btn-logout"
                  onClick={() => { setUserMenuOpen(false); logout().then(() => navigate('/auth')); }}
                  className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-1.5 text-sm text-destructive-text transition-colors hover:bg-destructive-bg"
                >
                  <LogOut size={15} />
                  Sign out
                </button>
              </div>
            )}

            {/* Profile button */}
            <button
              onClick={() => setUserMenuOpen((v) => !v)}
              className={cn(
                'flex items-center rounded-md transition-colors hover:bg-accent',
                isIconMode ? 'h-9 w-9 justify-center p-0' : 'w-full gap-2.5 px-2 py-1.5',
              )}
              title={isIconMode ? (user?.full_name ?? user?.email ?? 'Profile') : undefined}
            >
              <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary/12 text-xs font-semibold text-primary">
                {(user?.full_name ?? user?.email ?? 'U')[0].toUpperCase()}
              </div>
              {!isIconMode && (
                <>
                  <div className="min-w-0 flex-1 text-left">
                    <p className="truncate text-[13px] font-medium leading-tight text-foreground">
                      {user?.full_name ?? 'User'}
                    </p>
                    {user?.email && (
                      <p className="truncate text-xs leading-tight text-muted-foreground">
                        {user.email}
                      </p>
                    )}
                  </div>
                  <ChevronUp
                    size={13}
                    className={cn(
                      'shrink-0 text-muted-foreground transition-transform duration-150',
                      userMenuOpen ? 'rotate-0' : 'rotate-180',
                    )}
                  />
                </>
              )}
            </button>
          </div>
        </div>

        {/* Resize handle (desktop expanded only) */}
        {!collapsed && (
          <div
            onMouseDown={startResize}
            className="absolute right-0 top-0 bottom-0 w-1.5 cursor-col-resize group hidden md:block"
          >
            <div className="absolute inset-y-0 right-0 w-px transition-colors group-hover:bg-primary/50 group-active:bg-primary" />
          </div>
        )}
      </aside>

      <ProfileModal open={profileOpen} onClose={() => setProfileOpen(false)} />
      <UsageModal open={usageOpen} onClose={() => setUsageOpen(false)} />
      <SettingsModal open={settingsOpen} onClose={() => setSettingsOpen(false)} />
      <ShortcutOverlay />

      {/* ── MAIN CONTENT ─────────────────────────────────────────────── */}
      <div className="relative z-10 flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        <header className="flex h-14 shrink-0 items-center justify-between gap-3 border-b border-border bg-background px-4 md:px-6">
          <div className="flex min-w-0 items-center gap-3">
            {/* Mobile hamburger */}
            <button
              onClick={() => setMobileOpen(true)}
              className="rounded-md p-1.5 text-muted-foreground hover:bg-accent hover:text-foreground md:hidden"
              aria-label="Open sidebar"
            >
              <Menu className="h-5 w-5" />
            </button>
            {/* Desktop expand button (only when collapsed) */}
            {collapsed && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    onClick={() => setCollapsed(false)}
                    className="hidden rounded-md p-1.5 text-muted-foreground hover:bg-accent hover:text-foreground transition-colors md:flex"
                    aria-label="Expand sidebar"
                  >
                    <PanelLeftOpen className="h-5 w-5" />
                  </button>
                </TooltipTrigger>
                <TooltipContent side="bottom">Expand sidebar</TooltipContent>
              </Tooltip>
            )}
            <div className="flex min-w-0 items-baseline gap-3">
              <h2 className="truncate text-[15px] font-semibold text-foreground">
                {meta.title}
              </h2>
              <p className="hidden truncate text-[13px] text-muted-foreground md:block">{meta.subtitle}</p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <button
              onClick={openPalette}
              title="Search & jump to anything (Ctrl+K)"
              aria-label="Search and jump to anything (Ctrl+K)"
              className="flex h-8 items-center gap-2 rounded-md border border-border bg-card px-2 text-[13px] text-muted-foreground shadow-[var(--shadow-sm)] transition-colors hover:bg-accent hover:text-foreground sm:w-56 sm:px-2.5"
            >
              <Command className="h-3.5 w-3.5" />
              <span className="hidden flex-1 text-left sm:inline">Search…</span>
              <kbd className="hidden rounded border border-border px-1 font-sans text-[11px] text-muted-foreground sm:inline-block">
                Ctrl K
              </kbd>
            </button>
            <Tooltip>
              <TooltipTrigger asChild>
                <div className="flex items-center gap-1.5">
                  <span
                    className={`h-2 w-2 rounded-full transition-colors ${
                      isHealthy ? 'bg-success-text' : 'bg-destructive-text'
                    }`}
                  />
                  <span className="hidden text-xs text-muted-foreground sm:block">
                    {isHealthy ? 'Connected' : 'Offline'}
                  </span>
                </div>
              </TooltipTrigger>
              <TooltipContent side="bottom">{isHealthy ? 'Backend connected' : 'Backend unreachable'}</TooltipContent>
            </Tooltip>
            {user?.is_admin && <ModelSwitcher />}
          </div>
        </header>

        <main
          className={cn(
            'relative z-0 flex min-h-0 flex-1 flex-col p-4 md:p-6',
            isQueryPage ? 'overflow-hidden pb-0 md:pb-0' : 'overflow-auto custom-scrollbar',
          )}
        >
          <Suspense
            fallback={
              <div className="flex flex-1 items-center justify-center" role="status" aria-label="Loading page">
                <div className="h-6 w-6 animate-spin rounded-full border-2 border-border border-t-transparent motion-reduce:animate-none" />
              </div>
            }
          >
            <PageTransition>
              <Outlet />
            </PageTransition>
          </Suspense>
        </main>
      </div>
    </div>
  );
};

export default Layout;
