/**
 * AdminPage — platform admins only (route-guarded; every API call is
 * require_admin on the backend). Two tabs:
 *  - Users: every account; for a selected user shows their chats (readable in
 *    full), connections and teams, with delete / deactivate / admin controls.
 *  - Admins: who is an admin. Any admin can add one; only the owner can remove
 *    one (the backend enforces this too). Connection secrets are never shown.
 *  - Requests: deactivated accounts asking to be reactivated. Any admin can
 *    approve (reactivates the account) or reject; the user is emailed.
 *  - Audit log: every admin change (who, what, to whom, when).
 * A user's daily AI-query limit is set from their detail view.
 */
import { useEffect, useState } from 'react';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Database, Gauge, History, Inbox, MessageSquare, Search, ShieldCheck, Trash2, Users } from 'lucide-react';
import {
  adminDeleteChat,
  adminDeleteConnection,
  adminDeleteWorkspace,
  adminDecideReactivation,
  adminListAudit,
  adminSetDailyLimit,
  adminGetChat,
  adminGetUser,
  adminGrantAdmin,
  adminListAdmins,
  adminListReactivationRequests,
  adminListUsers,
  adminRevokeAdmin,
  adminSetUserActive,
  handleApiError,
  type AdminUser,
  type ReactivationStatusFilter,
} from '@/api/client';
import { useAuth } from '@/context/AuthContext';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { EmptyState } from '@/components/ui/empty-state';
import { toast } from '@/components/ui/toast';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { cn } from '@/lib/utils';

const fmt = (iso: string) =>
  new Date(iso).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });

/** Two-step inline confirm: first click arms, second click acts. */
function ConfirmButton({
  label,
  confirmLabel,
  onConfirm,
  disabled,
  icon: Icon = Trash2,
}: {
  label: string;
  confirmLabel: string;
  onConfirm: () => void;
  disabled?: boolean;
  icon?: typeof Trash2;
}) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const t = window.setTimeout(() => setArmed(false), 4000);
    return () => window.clearTimeout(t);
  }, [armed]);
  return armed ? (
    <Button size="sm" variant="destructive" disabled={disabled} onClick={() => { setArmed(false); onConfirm(); }}>
      {confirmLabel}
    </Button>
  ) : (
    <Button size="sm" variant="ghost" disabled={disabled} onClick={() => setArmed(true)}>
      <Icon /> {label}
    </Button>
  );
}

/** Owner / Admin badge for an account row. */
function RoleBadge({ isOwner, isAdmin }: { isOwner: boolean; isAdmin: boolean }) {
  if (isOwner) return <Badge>Owner</Badge>;
  if (isAdmin) return <Badge variant="secondary">Admin</Badge>;
  return null;
}

/** Admin mutations shared by the Users detail and the Admins tab. */
function useAdminMutations() {
  const qc = useQueryClient();
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['admin-admins'] });
    qc.invalidateQueries({ queryKey: ['admin-users'] });
    qc.invalidateQueries({ queryKey: ['admin-user'] });
  };
  const onError = (err: unknown) => toast({ title: handleApiError(err), variant: 'error' });
  const grant = useMutation({
    mutationFn: (userId: string) => adminGrantAdmin(userId),
    onSuccess: (a) => {
      refresh();
      toast({ title: `${a.email} is now an admin`, variant: 'success' });
    },
    onError,
  });
  const revoke = useMutation({
    mutationFn: (userId: string) => adminRevokeAdmin(userId),
    onSuccess: () => {
      refresh();
      toast({ title: 'Admin access removed', variant: 'success' });
    },
    onError,
  });
  return { grant, revoke };
}

const AdminPage = () => {
  const [tab, setTab] = useState('users');
  // Pending count for the tab label; refreshed every minute so new requests show up.
  const pendingQ = useQuery({
    queryKey: ['admin-reactivation', 'pending'],
    queryFn: () => adminListReactivationRequests('pending'),
    refetchInterval: 60_000,
  });
  const pending = pendingQ.data?.pending ?? 0;
  return (
    <Tabs value={tab} onValueChange={setTab} className="mx-auto flex w-full max-w-6xl flex-col gap-6">
      <TabsList className="max-w-lg">
        <TabsTrigger value="users">Users</TabsTrigger>
        <TabsTrigger value="admins">Admins</TabsTrigger>
        <TabsTrigger value="audit">Audit log</TabsTrigger>
        <TabsTrigger value="requests" aria-label={pending ? `Requests, ${pending} pending` : 'Requests'}>
          Requests
          {pending > 0 && (
            <span className="ml-1.5 rounded-full bg-primary/10 px-1.5 text-[11px] tabular-nums text-primary">{pending}</span>
          )}
        </TabsTrigger>
      </TabsList>
      <TabsContent value="users">
        <UsersTab />
      </TabsContent>
      <TabsContent value="admins">
        <AdminsTab />
      </TabsContent>
      <TabsContent value="requests">
        <RequestsTab />
      </TabsContent>
      <TabsContent value="audit">
        <AuditTab />
      </TabsContent>
    </Tabs>
  );
};

function UsersTab() {
  const [query, setQuery] = useState('');
  const [debounced, setDebounced] = useState('');
  const [selected, setSelected] = useState<string | null>(null);

  useEffect(() => {
    const t = window.setTimeout(() => setDebounced(query.trim()), 250);
    return () => window.clearTimeout(t);
  }, [query]);

  const usersQ = useQuery({ queryKey: ['admin-users', debounced], queryFn: () => adminListUsers(debounced, 200) });
  const users = usersQ.data?.items ?? [];

  return (
    <div className="grid w-full gap-6 lg:grid-cols-[340px_minmax(0,1fr)]">
      <aside className="flex min-w-0 flex-col gap-3">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            aria-label="Search accounts"
            className="pl-8"
            placeholder="Search accounts by name or email"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <p className="text-xs text-muted-foreground">
          {usersQ.data ? `${usersQ.data.total} account${usersQ.data.total === 1 ? '' : 's'}` : ' '}
        </p>
        {usersQ.isLoading ? (
          <Skeleton className="h-64" />
        ) : (
          <ul className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-card">
            {users.map((u) => (
              <li key={u.id}>
                <button
                  type="button"
                  onClick={() => setSelected(u.id)}
                  aria-current={selected === u.id ? 'true' : undefined}
                  className={cn(
                    'flex w-full items-center gap-3 px-3 py-2.5 text-left transition-colors hover:bg-accent/60',
                    selected === u.id && 'bg-accent',
                  )}
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm text-foreground">{u.full_name || u.email}</p>
                    {u.full_name && <p className="truncate text-xs text-muted-foreground">{u.email}</p>}
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <RoleBadge isOwner={u.is_owner} isAdmin={u.is_admin} />
                    {!u.is_active && <Badge variant="destructive">Inactive</Badge>}
                    {!u.is_verified && <Badge variant="warning">Unverified</Badge>}
                    <span className="text-xs tabular-nums text-muted-foreground" title="Chats">
                      {u.chat_count}
                    </span>
                  </div>
                </button>
              </li>
            ))}
          </ul>
        )}
      </aside>

      <main className="min-w-0">
        {selected ? (
          <UserDetail key={selected} userId={selected} />
        ) : (
          <EmptyState
            icon={Users}
            title="Select an account"
            description="See a user's chats, connections and teams, and manage their access."
          />
        )}
      </main>
    </div>
  );
}

const ACTION_LABELS: Record<string, string> = {
  owner_claimed: 'Claimed owner',
  admin_granted: 'Made admin',
  admin_revoked: 'Removed admin',
  user_deactivated: 'Deactivated account',
  user_reactivated: 'Reactivated account',
  reactivation_approved: 'Approved reactivation',
  reactivation_rejected: 'Rejected reactivation',
  chat_deleted: 'Deleted chat',
  connection_deleted: 'Deleted connection',
  workspace_deleted: 'Deleted team',
  query_limit_changed: 'Changed daily limit',
};

const limitText = (v: unknown) => (v === null || v === undefined ? 'default' : v === 0 ? 'unlimited' : String(v));

function AuditTab() {
  const [action, setAction] = useState('');
  const PAGE = 50;
  // Page by offset (the API caps one page at 200), appending older events.
  const auditQ = useInfiniteQuery({
    queryKey: ['admin-audit', action],
    queryFn: ({ pageParam }) => adminListAudit(action || undefined, PAGE, pageParam),
    initialPageParam: 0,
    getNextPageParam: (last, all) => {
      const loaded = all.reduce((n, p) => n + p.items.length, 0);
      return loaded < last.total ? loaded : undefined;
    },
  });
  const items = auditQ.data?.pages.flatMap((p) => p.items) ?? [];
  const total = auditQ.data?.pages[0]?.total ?? 0;
  const actions = auditQ.data?.pages[0]?.actions ?? [];

  return (
    <div className="flex max-w-4xl flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold">Audit log</h2>
          <p className="mt-0.5 text-sm text-muted-foreground">
            Every change an admin made, newest first. Viewing someone&apos;s data isn&apos;t recorded.
          </p>
        </div>
        <select
          value={action}
          onChange={(e) => setAction(e.target.value)}
          aria-label="Filter by action"
          className="h-8 rounded-md border border-border bg-card px-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
        >
          <option value="">All actions</option>
          {actions.map((a) => (
            <option key={a} value={a}>
              {ACTION_LABELS[a] ?? a}
            </option>
          ))}
        </select>
      </div>

      {auditQ.isLoading ? (
        <Skeleton className="h-40" />
      ) : items.length === 0 ? (
        <EmptyState icon={History} title="Nothing recorded yet" description="Admin changes will appear here." />
      ) : (
        <>
          <ul className="divide-y divide-border rounded-lg border border-border bg-card">
            {items.map((e) => {
              const details = (e.details ?? {}) as Record<string, unknown>;
              return (
                <li key={e.id} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 px-4 py-2.5 text-sm">
                  <span className="w-40 shrink-0 text-xs tabular-nums text-muted-foreground">{fmt(e.created_at)}</span>
                  <span className="min-w-0 flex-1">
                    <span className="text-foreground">{e.actor_email}</span>{' '}
                    <span className="text-muted-foreground">{(ACTION_LABELS[e.action] ?? e.action).toLowerCase()}</span>{' '}
                    {e.target_label ? (
                      <span className="text-foreground">{e.target_label}</span>
                    ) : e.target_id ? (
                      <span className="font-mono text-xs text-muted-foreground">{e.target_id}</span>
                    ) : null}
                    {e.action === 'query_limit_changed' && (
                      <span className="text-muted-foreground">
                        {' '}({limitText(details.from)} → {limitText(details.to)})
                      </span>
                    )}
                  </span>
                </li>
              );
            })}
          </ul>
          {auditQ.hasNextPage && (
            <Button
              variant="ghost"
              size="sm"
              className="self-start"
              disabled={auditQ.isFetchingNextPage}
              onClick={() => void auditQ.fetchNextPage()}
            >
              Show more ({total - items.length} older)
            </Button>
          )}
        </>
      )}
    </div>
  );
}

/** Set a user's daily AI-query limit: a number, unlimited (0), or the platform default. */
function DailyLimitControl({ userId, current, isAdmin }: { userId: string; current: number | null; isAdmin: boolean }) {
  const qc = useQueryClient();
  const [value, setValue] = useState(current === null ? '' : String(current));
  useEffect(() => setValue(current === null ? '' : String(current)), [current]);
  const save = useMutation({
    mutationFn: (limit: number | null) => adminSetDailyLimit(userId, limit),
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: ['admin-user', userId] });
      qc.invalidateQueries({ queryKey: ['admin-users'] });
      qc.invalidateQueries({ queryKey: ['admin-audit'] });
      toast({
        title:
          r.daily_query_limit === null
            ? 'Daily limit reset to the platform default'
            : r.daily_query_limit === 0
              ? 'Daily limit removed (unlimited)'
              : `Daily limit set to ${r.daily_query_limit} queries`,
        variant: 'success',
      });
    },
    onError: (err) => toast({ title: handleApiError(err), variant: 'error' }),
  });
  const parsed = value.trim() === '' ? null : Number(value);
  const invalid = parsed !== null && (!Number.isInteger(parsed) || parsed < 0 || parsed > 100000);

  return (
    <section aria-labelledby="admin-limit" className="flex flex-col gap-2">
      <h3 id="admin-limit" className="flex items-center gap-2 text-sm font-semibold">
        <Gauge className="h-4 w-4 text-muted-foreground" aria-hidden="true" /> Daily query limit
      </h3>
      {isAdmin && (
        <p className="text-sm text-muted-foreground">Admins are never limited; this applies if they stop being one.</p>
      )}
      <form
        className="flex flex-wrap items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (!invalid) save.mutate(parsed);
        }}
      >
        <Input
          type="number"
          min={0}
          max={100000}
          inputMode="numeric"
          aria-label="Queries per day"
          placeholder="Platform default"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          className="w-40"
          aria-invalid={invalid || undefined}
        />
        <Button type="submit" size="sm" variant="outline" disabled={invalid || save.isPending}>
          Save
        </Button>
        {current !== null && (
          <Button type="button" size="sm" variant="ghost" disabled={save.isPending} onClick={() => save.mutate(null)}>
            Use default
          </Button>
        )}
      </form>
      <p className="text-xs text-muted-foreground">
        AI queries per day (resets at midnight UTC). 0 = unlimited; empty = platform default.
      </p>
    </section>
  );
}

const STATUS_FILTERS: { value: ReactivationStatusFilter; label: string }[] = [
  { value: 'pending', label: 'Pending' },
  { value: 'all', label: 'All' },
];

function RequestsTab() {
  const qc = useQueryClient();
  const [filter, setFilter] = useState<ReactivationStatusFilter>('pending');
  const listQ = useQuery({
    queryKey: ['admin-reactivation', filter],
    queryFn: () => adminListReactivationRequests(filter),
  });
  const decide = useMutation({
    mutationFn: ({ id, approve }: { id: string; approve: boolean }) => adminDecideReactivation(id, approve),
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: ['admin-reactivation'] });
      qc.invalidateQueries({ queryKey: ['admin-users'] });
      qc.invalidateQueries({ queryKey: ['admin-user', r.user_id] });
      toast({
        title: r.status === 'approved' ? `${r.email} reactivated` : `Request from ${r.email} rejected`,
        description: 'They were emailed the decision.',
        variant: 'success',
      });
    },
    onError: (err) => toast({ title: handleApiError(err), variant: 'error' }),
  });
  const items = listQ.data?.items ?? [];

  return (
    <div className="flex max-w-3xl flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold">Reactivation requests</h2>
          <p className="mt-0.5 text-sm text-muted-foreground">
            Deactivated accounts that signed in and asked to be reactivated. Approving reactivates the account.
          </p>
        </div>
        <div className="flex gap-1" role="group" aria-label="Filter requests">
          {STATUS_FILTERS.map((f) => (
            <Button
              key={f.value}
              size="sm"
              variant={filter === f.value ? 'secondary' : 'ghost'}
              aria-pressed={filter === f.value}
              onClick={() => setFilter(f.value)}
            >
              {f.label}
            </Button>
          ))}
        </div>
      </div>

      {listQ.isLoading ? (
        <Skeleton className="h-40" />
      ) : items.length === 0 ? (
        <EmptyState
          icon={Inbox}
          title={filter === 'pending' ? 'No pending requests' : 'No requests yet'}
          description="When a deactivated account signs in and asks to be reactivated, it shows up here."
        />
      ) : (
        <ul className="divide-y divide-border rounded-lg border border-border bg-card">
          {items.map((r) => (
            <li key={r.id} className="flex flex-col gap-2 px-4 py-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate text-sm text-foreground">{r.full_name || r.email}</p>
                  <p className="truncate text-xs text-muted-foreground">
                    {r.full_name ? `${r.email} · ` : ''}asked {fmt(r.created_at)}
                  </p>
                </div>
                {r.status === 'pending' ? (
                  <div className="flex shrink-0 gap-2">
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={decide.isPending}
                      onClick={() => decide.mutate({ id: r.id, approve: false })}
                    >
                      Reject
                    </Button>
                    <Button
                      size="sm"
                      disabled={decide.isPending}
                      onClick={() => decide.mutate({ id: r.id, approve: true })}
                    >
                      Approve
                    </Button>
                  </div>
                ) : (
                  <div className="flex shrink-0 flex-col items-end gap-1">
                    <Badge variant={r.status === 'approved' ? 'success' : 'secondary'}>
                      {r.status === 'approved' ? 'Approved' : 'Rejected'}
                    </Badge>
                    {r.decided_at && (
                      <span className="text-xs text-muted-foreground">
                        {r.decided_by_email ? `by ${r.decided_by_email} · ` : ''}
                        {fmt(r.decided_at)}
                      </span>
                    )}
                  </div>
                )}
              </div>
              {r.message && (
                <p className="whitespace-pre-wrap rounded-md bg-muted px-3 py-2 text-sm text-foreground/90">{r.message}</p>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function AdminsTab() {
  const { user: me } = useAuth();
  const { grant, revoke } = useAdminMutations();
  const [query, setQuery] = useState('');
  const [debounced, setDebounced] = useState('');
  useEffect(() => {
    const t = window.setTimeout(() => setDebounced(query.trim()), 250);
    return () => window.clearTimeout(t);
  }, [query]);

  const adminsQ = useQuery({ queryKey: ['admin-admins'], queryFn: adminListAdmins });
  const searchQ = useQuery({
    queryKey: ['admin-users', debounced, 'candidates'],
    queryFn: () => adminListUsers(debounced, 8),
    enabled: debounced.length > 0,
  });
  const candidates = (searchQ.data?.items ?? []).filter((u) => !u.is_admin);

  return (
    <div className="flex max-w-3xl flex-col gap-8">
      <section aria-labelledby="admins-list" className="flex flex-col gap-3">
        <div>
          <h2 id="admins-list" className="text-sm font-semibold">Admins</h2>
          <p className="mt-0.5 text-sm text-muted-foreground">
            Admins can open this page and add other admins. Only the owner can remove an admin.
          </p>
        </div>
        {adminsQ.isLoading ? (
          <Skeleton className="h-32" />
        ) : (
          <ul className="divide-y divide-border rounded-lg border border-border bg-card">
            {(adminsQ.data ?? []).map((a) => (
              <li key={a.id} className="flex items-center gap-3 px-4 py-2.5">
                <ShieldCheck className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm text-foreground">
                    {a.full_name || a.email}
                    {a.id === me?.id && <span className="text-muted-foreground"> (you)</span>}
                  </p>
                  {a.full_name && <p className="truncate text-xs text-muted-foreground">{a.email}</p>}
                </div>
                <RoleBadge isOwner={a.is_owner} isAdmin />
                {!a.is_active && <Badge variant="destructive">Inactive</Badge>}
                {me?.is_owner && !a.is_owner && (
                  <ConfirmButton
                    label="Remove"
                    confirmLabel="Confirm remove admin"
                    disabled={revoke.isPending}
                    onConfirm={() => revoke.mutate(a.id)}
                  />
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="admins-add" className="flex flex-col gap-3">
        <h2 id="admins-add" className="text-sm font-semibold">Add an admin</h2>
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            aria-label="Search accounts to make admin"
            className="pl-8"
            placeholder="Search accounts by name or email"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        {debounced &&
          (searchQ.isLoading ? (
            <Skeleton className="h-20" />
          ) : candidates.length === 0 ? (
            <p className="text-sm text-muted-foreground">No matching accounts that aren't already admins.</p>
          ) : (
            <ul className="divide-y divide-border rounded-lg border border-border bg-card">
              {candidates.map((u) => (
                <li key={u.id} className="flex items-center gap-3 px-4 py-2.5">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm text-foreground">{u.full_name || u.email}</p>
                    {u.full_name && <p className="truncate text-xs text-muted-foreground">{u.email}</p>}
                  </div>
                  {!u.is_active ? (
                    <Badge variant="destructive">Inactive</Badge>
                  ) : !u.is_verified ? (
                    <Badge variant="warning">Unverified</Badge>
                  ) : (
                    <Button size="sm" variant="outline" disabled={grant.isPending} onClick={() => grant.mutate(u.id)}>
                      Make admin
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          ))}
      </section>
    </div>
  );
}

function UserDetail({ userId }: { userId: string }) {
  const qc = useQueryClient();
  const { user: me } = useAuth();
  const [openChat, setOpenChat] = useState<string | null>(null);
  const detailQ = useQuery({ queryKey: ['admin-user', userId], queryFn: () => adminGetUser(userId) });
  const { grant, revoke } = useAdminMutations();

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['admin-user', userId] });
    qc.invalidateQueries({ queryKey: ['admin-users'] });
  };
  const setActive = useMutation({
    mutationFn: (active: boolean) => adminSetUserActive(userId, active),
    onSuccess: (u: AdminUser) => {
      refresh();
      toast({ title: u.is_active ? `${u.email} reactivated` : `${u.email} deactivated and signed out`, variant: 'success' });
    },
    onError: (err) => toast({ title: handleApiError(err), variant: 'error' }),
  });
  const deleteConnection = useMutation({
    mutationFn: (cid: string) => adminDeleteConnection(userId, cid),
    onSuccess: () => {
      refresh();
      toast({ title: 'Connection deleted', variant: 'success' });
    },
  });
  const deleteWorkspace = useMutation({
    mutationFn: (wsId: string) => adminDeleteWorkspace(wsId),
    onSuccess: () => {
      refresh();
      toast({ title: 'Team deleted', variant: 'success' });
    },
  });

  if (detailQ.isLoading) return <Skeleton className="h-96" />;
  const d = detailQ.data;
  if (!d) return null;
  if (openChat) return <ChatView userId={userId} sessionId={openChat} onBack={() => setOpenChat(null)} />;
  const isSelf = me?.id === d.user.id;
  // Deactivating an admin takes their access away, so it's owner-only (like removing admin).
  const canDeactivate = !isSelf && (!d.user.is_admin || Boolean(me?.is_owner && !d.user.is_owner));

  return (
    <div className="flex flex-col gap-8">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="truncate text-xl font-semibold">{d.user.full_name || d.user.email}</h2>
          <p className="mt-0.5 text-sm text-muted-foreground">
            {d.user.email} · {d.user.auth_provider} sign-in · joined {fmt(d.user.created_at)}
          </p>
          <div className="mt-2 flex gap-1.5">
            <RoleBadge isOwner={d.user.is_owner} isAdmin={d.user.is_admin} />
            <Badge variant={d.user.is_active ? 'success' : 'destructive'}>{d.user.is_active ? 'Active' : 'Inactive'}</Badge>
            {!d.user.is_verified && <Badge variant="warning">Unverified</Badge>}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {!d.user.is_admin && d.user.is_active && d.user.is_verified && (
            <Button size="sm" variant="outline" disabled={grant.isPending} onClick={() => grant.mutate(d.user.id)}>
              <ShieldCheck /> Make admin
            </Button>
          )}
          {d.user.is_admin && !d.user.is_owner && me?.is_owner && (
            <ConfirmButton
              label="Remove admin"
              confirmLabel="Confirm remove admin"
              icon={ShieldCheck}
              disabled={revoke.isPending}
              onConfirm={() => revoke.mutate(d.user.id)}
            />
          )}
          {d.user.is_active
            ? canDeactivate && (
                <ConfirmButton
                  label="Deactivate"
                  confirmLabel="Confirm: sign out & block"
                  disabled={setActive.isPending}
                  onConfirm={() => setActive.mutate(false)}
                />
              )
            : !isSelf && (
                <Button size="sm" variant="outline" disabled={setActive.isPending} onClick={() => setActive.mutate(true)}>
                  Reactivate
                </Button>
              )}
        </div>
      </header>

      <DailyLimitControl userId={d.user.id} current={d.user.daily_query_limit ?? null} isAdmin={d.user.is_admin} />

      <section aria-labelledby="admin-chats" className="flex flex-col gap-3">
        <h3 id="admin-chats" className="text-sm font-semibold">
          Chats <span className="font-normal text-muted-foreground">({d.sessions.length})</span>
        </h3>
        {d.sessions.length === 0 ? (
          <p className="text-sm text-muted-foreground">No chats.</p>
        ) : (
          <ul className="divide-y divide-border rounded-lg border border-border bg-card">
            {d.sessions.map((s) => (
              <li key={s.id}>
                <button
                  type="button"
                  onClick={() => setOpenChat(s.id)}
                  className="flex w-full items-center gap-3 px-4 py-2.5 text-left transition-colors hover:bg-accent/60"
                >
                  <MessageSquare className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                  <span className="min-w-0 flex-1 truncate text-sm">{s.title}</span>
                  <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                    {s.message_count} msg · {fmt(s.updated_at)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="admin-conns" className="flex flex-col gap-3">
        <h3 id="admin-conns" className="text-sm font-semibold">Database connections</h3>
        <ul className="divide-y divide-border rounded-lg border border-border bg-card">
          {d.connections.map((c) => (
            <li key={String(c.connection_id)} className="flex items-center gap-3 px-4 py-2.5">
              <Database className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              <span className="min-w-0 flex-1 truncate text-sm">
                {String(c.name)}
                <span className="text-muted-foreground">
                  {' '}· {String(c.db_type)}
                  {c.workspace_name ? ` · shared with ${String(c.workspace_name)}` : ''}
                  {c.has_dsn ? '' : ' · server default'}
                </span>
              </span>
              {Boolean(c.has_dsn) && (
                <ConfirmButton
                  label="Delete"
                  confirmLabel="Confirm delete"
                  disabled={deleteConnection.isPending}
                  onConfirm={() => deleteConnection.mutate(String(c.connection_id))}
                />
              )}
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="admin-teams" className="flex flex-col gap-3">
        <h3 id="admin-teams" className="text-sm font-semibold">Teams</h3>
        {d.workspaces.length === 0 ? (
          <p className="text-sm text-muted-foreground">Not in any team.</p>
        ) : (
          <ul className="divide-y divide-border rounded-lg border border-border bg-card">
            {d.workspaces.map((w) => (
              <li key={String(w.id)} className="flex items-center gap-3 px-4 py-2.5">
                <Users className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                <span className="min-w-0 flex-1 truncate text-sm">
                  {String(w.name)} <span className="text-muted-foreground">· {String(w.role)}</span>
                </span>
                <ConfirmButton
                  label="Delete team"
                  confirmLabel="Confirm delete team"
                  disabled={deleteWorkspace.isPending}
                  onConfirm={() => deleteWorkspace.mutate(String(w.id))}
                />
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function ChatView({ userId, sessionId, onBack }: { userId: string; sessionId: string; onBack: () => void }) {
  const qc = useQueryClient();
  const chatQ = useQuery({ queryKey: ['admin-chat', userId, sessionId], queryFn: () => adminGetChat(userId, sessionId) });
  const del = useMutation({
    mutationFn: () => adminDeleteChat(userId, sessionId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin-user', userId] });
      qc.invalidateQueries({ queryKey: ['admin-users'] });
      toast({ title: 'Chat deleted', variant: 'success' });
      onBack();
    },
  });

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <Button variant="ghost" size="sm" onClick={onBack}>
          <ArrowLeft /> Back to user
        </Button>
        <ConfirmButton label="Delete chat" confirmLabel="Confirm delete" disabled={del.isPending} onConfirm={() => del.mutate()} />
      </div>
      {chatQ.isLoading ? (
        <Skeleton className="h-80" />
      ) : chatQ.data ? (
        <>
          <h2 className="text-lg font-semibold">{chatQ.data.title}</h2>
          <ol className="flex flex-col gap-4">
            {chatQ.data.messages.map((m) => (
              <li key={m.id} className="rounded-lg border border-border bg-card p-4">
                <p className="text-xs text-muted-foreground">{fmt(m.timestamp)}</p>
                <p className="mt-1 text-sm font-medium text-foreground">{m.question}</p>
                {m.answer && <p className="mt-2 text-sm text-foreground/90">{m.answer}</p>}
                {m.message && <p className="mt-2 text-sm text-muted-foreground">{m.message}</p>}
                {m.sql && (
                  <pre className="mt-3 overflow-x-auto rounded-md bg-muted px-3 py-2 font-mono text-[12px] leading-relaxed custom-scrollbar">
                    <code>{m.sql}</code>
                  </pre>
                )}
                <p className="mt-2 text-xs text-muted-foreground">
                  {m.is_valid === false ? 'Invalid SQL' : 'Valid SQL'}
                  {m.row_count !== null && m.row_count !== undefined ? ` · ${m.row_count} rows` : ''}
                  {m.confidence ? ` · ${m.confidence} confidence` : ''}
                  {m.execution_error ? ` · error: ${m.execution_error}` : ''}
                </p>
              </li>
            ))}
          </ol>
        </>
      ) : null}
    </div>
  );
}

export default AdminPage;
