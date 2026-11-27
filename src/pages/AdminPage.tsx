/**
 * AdminPage — platform admins only (route-guarded; every API call is
 * require_admin on the backend). Lists every account; for a selected user
 * shows their chats (readable in full), connections and teams, with delete
 * and deactivate controls. Connection secrets are never shown.
 */
import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Database, MessageSquare, Search, Trash2, Users } from 'lucide-react';
import {
  adminDeleteChat,
  adminDeleteConnection,
  adminDeleteWorkspace,
  adminGetChat,
  adminGetUser,
  adminListUsers,
  adminSetUserActive,
  type AdminUser,
} from '@/api/client';
import { useAuth } from '@/context/AuthContext';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { EmptyState } from '@/components/ui/empty-state';
import { toast } from '@/components/ui/toast';
import { cn } from '@/lib/utils';

const fmt = (iso: string) =>
  new Date(iso).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });

/** Two-step inline confirm: first click arms, second click acts. */
function ConfirmButton({
  label,
  confirmLabel,
  onConfirm,
  disabled,
}: {
  label: string;
  confirmLabel: string;
  onConfirm: () => void;
  disabled?: boolean;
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
      <Trash2 /> {label}
    </Button>
  );
}

const AdminPage = () => {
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
    <div className="mx-auto grid w-full max-w-6xl gap-6 lg:grid-cols-[340px_minmax(0,1fr)]">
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
};

function UserDetail({ userId }: { userId: string }) {
  const qc = useQueryClient();
  const { user: me } = useAuth();
  const [openChat, setOpenChat] = useState<string | null>(null);
  const detailQ = useQuery({ queryKey: ['admin-user', userId], queryFn: () => adminGetUser(userId) });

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

  return (
    <div className="flex flex-col gap-8">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="truncate text-xl font-semibold">{d.user.full_name || d.user.email}</h2>
          <p className="mt-0.5 text-sm text-muted-foreground">
            {d.user.email} · {d.user.auth_provider} sign-in · joined {fmt(d.user.created_at)}
          </p>
          <div className="mt-2 flex gap-1.5">
            <Badge variant={d.user.is_active ? 'success' : 'destructive'}>{d.user.is_active ? 'Active' : 'Inactive'}</Badge>
            {!d.user.is_verified && <Badge variant="warning">Unverified</Badge>}
          </div>
        </div>
        {!isSelf &&
          (d.user.is_active ? (
            <ConfirmButton
              label="Deactivate"
              confirmLabel="Confirm: sign out & block"
              disabled={setActive.isPending}
              onConfirm={() => setActive.mutate(false)}
            />
          ) : (
            <Button size="sm" variant="outline" disabled={setActive.isPending} onClick={() => setActive.mutate(true)}>
              Reactivate
            </Button>
          ))}
      </header>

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
