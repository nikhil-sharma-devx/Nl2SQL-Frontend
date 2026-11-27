/**
 * TeamPage — workspaces: who's in them, what they share, and the shared glossary.
 *
 * Roles (enforced by the backend's WorkspaceService; the UI only hides
 * controls a role can't use):
 *   admin  — add/remove members, change roles, share connections, rename/delete
 *   editor — manage the workspace glossary
 *   member — query shared connections; read the glossary and certified metrics
 *
 * Admins invite verified accounts (picked from the directory or by exact
 * email); the invitee sees a notification and accepts or declines here.
 * API errors surface through the global error toast.
 */
import { FormEvent, useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BookOpen, Check, Database, Mail, LogOut, Plus, Trash2, Users, X } from 'lucide-react';
import {
  acceptInvitation,
  cancelWorkspaceInvitation,
  changeWorkspaceMemberRole,
  declineInvitation,
  createWorkspace,
  createWorkspaceGlossaryEntry,
  deleteWorkspace,
  deleteWorkspaceGlossaryEntry,
  getWorkspace,
  listWorkspaceGlossary,
  listWorkspaces,
  removeWorkspaceMember,
  type WorkspaceRole,
} from '@/api/client';
import { useAuth } from '@/context/AuthContext';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { EmptyState } from '@/components/ui/empty-state';
import { toast } from '@/components/ui/toast';
import { cn } from '@/lib/utils';
import InvitePicker from '@/features/team/InvitePicker';
import { MY_INVITATIONS_KEY, useInvitations } from '@/hooks/useInvitations';

const ROLES: { value: WorkspaceRole; label: string; hint: string }[] = [
  { value: 'member', label: 'Member', hint: 'Query shared connections' },
  { value: 'editor', label: 'Editor', hint: 'Also edits the shared glossary' },
  { value: 'admin', label: 'Admin', hint: 'Also manages members and sharing' },
];
const RANK: Record<WorkspaceRole, number> = { member: 0, editor: 1, admin: 2 };

const TeamPage = () => {
  const qc = useQueryClient();
  const { user } = useAuth();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [newName, setNewName] = useState('');

  const workspacesQ = useQuery({ queryKey: ['workspaces'], queryFn: listWorkspaces });
  const workspaces = workspacesQ.data ?? [];
  const activeId = selectedId ?? workspaces[0]?.id ?? null;

  useEffect(() => {
    if (selectedId && !workspaces.some((w) => w.id === selectedId)) setSelectedId(null);
  }, [workspaces, selectedId]);

  const create = useMutation({
    mutationFn: (name: string) => createWorkspace(name),
    onSuccess: (ws) => {
      setNewName('');
      setSelectedId(ws.id);
      qc.invalidateQueries({ queryKey: ['workspaces'] });
      toast({ title: `Workspace "${ws.name}" created`, variant: 'success' });
    },
  });

  const onCreate = (e: FormEvent) => {
    e.preventDefault();
    if (newName.trim()) create.mutate(newName.trim());
  };

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-6">
      <IncomingInvitations onJoined={(id) => setSelectedId(id)} />
      <div className="grid gap-6 md:grid-cols-[240px_minmax(0,1fr)]">
        {/* ── Workspace list ─────────────────────────────────────── */}
        <aside className="flex flex-col gap-3">
          <p className="text-xs font-medium text-muted-foreground">Your workspaces</p>
          {workspacesQ.isLoading ? (
            <Skeleton className="h-20" />
          ) : (
            <nav className="flex flex-col gap-0.5" aria-label="Workspaces">
              {workspaces.map((w) => (
                <button
                  key={w.id}
                  type="button"
                  onClick={() => setSelectedId(w.id)}
                  aria-current={w.id === activeId ? 'page' : undefined}
                  className={cn(
                    'flex items-center justify-between rounded-md px-2.5 py-1.5 text-left text-sm transition-colors',
                    w.id === activeId ? 'bg-accent font-medium text-foreground' : 'text-muted-foreground hover:bg-accent/70 hover:text-foreground',
                  )}
                >
                  <span className="truncate">{w.name}</span>
                  <span className="ml-2 shrink-0 text-xs tabular-nums text-muted-foreground">{w.member_count}</span>
                </button>
              ))}
            </nav>
          )}
          <form onSubmit={onCreate} className="flex gap-2">
            <Input
              aria-label="New workspace name"
              placeholder="New workspace"
              value={newName}
              maxLength={120}
              onChange={(e) => setNewName(e.target.value)}
            />
            <Button type="submit" variant="outline" size="icon" disabled={!newName.trim() || create.isPending} aria-label="Create workspace">
              <Plus />
            </Button>
          </form>
        </aside>

        {/* ── Workspace detail ───────────────────────────────────── */}
        <main className="min-w-0">
          {activeId ? (
            <WorkspaceDetail key={activeId} workspaceId={activeId} currentUserId={user?.id ?? ''} />
          ) : (
            !workspacesQ.isLoading && (
              <EmptyState
                icon={Users}
                title="No workspaces yet"
                description="Create a workspace to share a database connection, its glossary and certified metrics with your team, or accept an invitation above."
              />
            )
          )}
        </main>
      </div>
    </div>
  );
};

function WorkspaceDetail({ workspaceId, currentUserId }: { workspaceId: string; currentUserId: string }) {
  const qc = useQueryClient();
  const detailQ = useQuery({ queryKey: ['workspace', workspaceId], queryFn: () => getWorkspace(workspaceId) });
  const glossaryQ = useQuery({
    queryKey: ['workspace-glossary', workspaceId],
    queryFn: () => listWorkspaceGlossary(workspaceId),
  });
  const [term, setTerm] = useState('');
  const [definition, setDefinition] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['workspace', workspaceId] });
    qc.invalidateQueries({ queryKey: ['workspaces'] });
  };

  const cancelInvite = useMutation({
    mutationFn: (invitationId: string) => cancelWorkspaceInvitation(workspaceId, invitationId),
    onSuccess: () => {
      refresh();
      qc.invalidateQueries({ queryKey: ['directory', workspaceId] });
    },
  });
  const changeRole = useMutation({
    mutationFn: ({ userId, next }: { userId: string; next: WorkspaceRole }) =>
      changeWorkspaceMemberRole(workspaceId, userId, next),
    onSuccess: refresh,
  });
  const removeMember = useMutation({
    mutationFn: (userId: string) => removeWorkspaceMember(workspaceId, userId),
    onSuccess: (_d, userId) => {
      refresh();
      // Leaving also changes which connections you can see.
      if (userId === currentUserId) qc.invalidateQueries({ queryKey: ['connections'] });
    },
  });
  const removeWorkspace = useMutation({
    mutationFn: () => deleteWorkspace(workspaceId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['workspaces'] });
      qc.invalidateQueries({ queryKey: ['connections'] });
      toast({ title: 'Workspace deleted', variant: 'success' });
    },
  });
  const addTerm = useMutation({
    mutationFn: () => createWorkspaceGlossaryEntry(workspaceId, term.trim(), definition.trim()),
    onSuccess: () => {
      setTerm('');
      setDefinition('');
      qc.invalidateQueries({ queryKey: ['workspace-glossary', workspaceId] });
    },
  });
  const deleteTerm = useMutation({
    mutationFn: (entryId: number) => deleteWorkspaceGlossaryEntry(workspaceId, entryId),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['workspace-glossary', workspaceId] }),
  });

  if (detailQ.isLoading) return <Skeleton className="h-64" />;
  const ws = detailQ.data;
  if (!ws) return null;
  const myRole = ws.role as WorkspaceRole;
  const isAdmin = myRole === 'admin';
  const canEditGlossary = RANK[myRole] >= RANK.editor;

  return (
    <div className="flex flex-col gap-8">
      <header className="flex flex-wrap items-baseline justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold">{ws.name}</h2>
          <p className="mt-0.5 text-sm text-muted-foreground">
            You are {myRole === 'admin' ? 'an' : 'a'} {myRole}.{' '}
            {ROLES.find((r) => r.value === myRole)?.hint}.
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="ghost" size="sm" onClick={() => removeMember.mutate(currentUserId)}>
            <LogOut /> Leave
          </Button>
          {isAdmin &&
            (confirmDelete ? (
              <>
                <Button variant="ghost" size="sm" onClick={() => setConfirmDelete(false)}>Cancel</Button>
                <Button variant="destructive" size="sm" onClick={() => removeWorkspace.mutate()}>
                  Delete workspace
                </Button>
              </>
            ) : (
              <Button variant="ghost" size="sm" onClick={() => setConfirmDelete(true)}>
                <Trash2 /> Delete
              </Button>
            ))}
        </div>
      </header>

      {/* Members */}
      <section aria-labelledby="members-heading" className="flex flex-col gap-3">
        <h3 id="members-heading" className="text-sm font-semibold">
          Members <span className="font-normal text-muted-foreground">({ws.members.length})</span>
        </h3>
        <ul className="divide-y divide-border rounded-lg border border-border bg-card">
          {ws.members.map((m) => (
            <li key={m.user_id} className="flex flex-wrap items-center gap-3 px-4 py-2.5">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm text-foreground">
                  {m.full_name || m.email}
                  {m.user_id === currentUserId && <span className="text-muted-foreground"> (you)</span>}
                </p>
                {m.full_name && <p className="truncate text-xs text-muted-foreground">{m.email}</p>}
              </div>
              {isAdmin ? (
                <Select
                  uiSize="sm"
                  aria-label={`Role for ${m.email}`}
                  value={m.role}
                  onChange={(e) => changeRole.mutate({ userId: m.user_id, next: e.target.value as WorkspaceRole })}
                >
                  {ROLES.map((r) => (
                    <option key={r.value} value={r.value}>{r.label}</option>
                  ))}
                </Select>
              ) : (
                <Badge variant="secondary" className="capitalize">{m.role}</Badge>
              )}
              {isAdmin && m.user_id !== currentUserId && (
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={`Remove ${m.email}`}
                  onClick={() => removeMember.mutate(m.user_id)}
                >
                  <Trash2 />
                </Button>
              )}
            </li>
          ))}
        </ul>
        {isAdmin && (ws.pending_invitations ?? []).length > 0 && (
          <div className="flex flex-col gap-2">
            <p className="text-xs font-medium text-muted-foreground">Waiting for a response</p>
            <ul className="divide-y divide-border rounded-lg border border-dashed border-border">
              {(ws.pending_invitations ?? []).map((inv) => (
                <li key={inv.id} className="flex items-center gap-3 px-4 py-2">
                  <Mail className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                  <span className="min-w-0 flex-1 truncate text-sm">
                    {inv.invitee_name || inv.invitee_email}
                    <span className="text-muted-foreground"> · invited as {inv.role}</span>
                  </span>
                  <Button variant="ghost" size="sm" onClick={() => cancelInvite.mutate(inv.id)}>
                    Cancel
                  </Button>
                </li>
              ))}
            </ul>
          </div>
        )}
        {isAdmin && <InvitePicker workspaceId={workspaceId} />}
      </section>

      {/* Shared connections */}
      <section aria-labelledby="connections-heading" className="flex flex-col gap-3">
        <h3 id="connections-heading" className="text-sm font-semibold">Shared connections</h3>
        {ws.connections.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Nothing shared yet.{' '}
            {isAdmin
              ? 'Share one of your own connections from Schema → Database connections.'
              : 'An admin can share a connection from their Schema page.'}
          </p>
        ) : (
          <ul className="divide-y divide-border rounded-lg border border-border bg-card">
            {ws.connections.map((c) => (
              <li key={c.connection_id} className="flex items-center gap-3 px-4 py-2.5">
                <Database className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                <span className="min-w-0 flex-1 truncate text-sm">{c.name}</span>
                <span className="truncate text-xs text-muted-foreground">Shared by {c.owner_email}</span>
              </li>
            ))}
          </ul>
        )}
        <p className="text-xs text-muted-foreground">
          Members query shared connections with the owner&apos;s table and column restrictions applied, and use
          the connection&apos;s certified metrics automatically.
        </p>
      </section>

      {/* Workspace glossary */}
      <section aria-labelledby="glossary-heading" className="flex flex-col gap-3">
        <h3 id="glossary-heading" className="text-sm font-semibold">Shared glossary</h3>
        {(glossaryQ.data ?? []).length === 0 ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <BookOpen className="h-4 w-4" aria-hidden="true" />
            No shared terms yet. Terms here are used for every member&apos;s questions on shared connections.
          </p>
        ) : (
          <dl className="divide-y divide-border rounded-lg border border-border bg-card">
            {(glossaryQ.data ?? []).map((g) => (
              <div key={g.id} className="flex items-start gap-3 px-4 py-2.5">
                <div className="min-w-0 flex-1">
                  <dt className="text-sm font-medium">{g.term}</dt>
                  <dd className="text-sm text-muted-foreground">{g.definition}</dd>
                </div>
                {canEditGlossary && (
                  <Button variant="ghost" size="icon" aria-label={`Delete ${g.term}`} onClick={() => deleteTerm.mutate(g.id)}>
                    <Trash2 />
                  </Button>
                )}
              </div>
            ))}
          </dl>
        )}
        {canEditGlossary && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (term.trim() && definition.trim()) addTerm.mutate();
            }}
            className="grid gap-2 sm:grid-cols-[180px_minmax(0,1fr)_auto]"
          >
            <Input aria-label="Term" placeholder="Term, e.g. Active customer" value={term} maxLength={200} onChange={(e) => setTerm(e.target.value)} />
            <Input
              aria-label="Definition"
              placeholder="Definition, e.g. ordered in the last 90 days"
              value={definition}
              maxLength={4000}
              onChange={(e) => setDefinition(e.target.value)}
            />
            <Button type="submit" variant="outline" disabled={!term.trim() || !definition.trim() || addTerm.isPending}>
              Add term
            </Button>
          </form>
        )}
      </section>
    </div>
  );
}

function IncomingInvitations({ onJoined }: { onJoined: (workspaceId: string) => void }) {
  const qc = useQueryClient();
  const { data: invitations = [] } = useInvitations();

  const done = () => {
    qc.invalidateQueries({ queryKey: MY_INVITATIONS_KEY });
    qc.invalidateQueries({ queryKey: ['workspaces'] });
    qc.invalidateQueries({ queryKey: ['connections'] });
  };
  const accept = useMutation({
    mutationFn: (id: string) => acceptInvitation(id),
    onSuccess: (ws) => {
      done();
      onJoined(ws.id);
      toast({ title: `You joined “${ws.name}”`, variant: 'success' });
    },
  });
  const decline = useMutation({
    mutationFn: (id: string) => declineInvitation(id),
    onSuccess: () => {
      done();
      toast({ title: 'Invitation declined', variant: 'success' });
    },
  });

  if (invitations.length === 0) return null;
  return (
    <section aria-labelledby="incoming-heading" className="rounded-xl border border-primary/30 bg-primary/[0.04] p-4">
      <h2 id="incoming-heading" className="text-sm font-semibold">
        Invitations for you <span className="font-normal text-muted-foreground">({invitations.length})</span>
      </h2>
      <ul className="mt-3 flex flex-col gap-2">
        {invitations.map((inv) => (
          <li key={inv.id} className="flex flex-wrap items-center gap-3 rounded-lg border border-border bg-card px-4 py-3">
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium text-foreground">{inv.workspace_name}</p>
              <p className="text-xs text-muted-foreground">
                {inv.invited_by_email ?? 'A teammate'} invited you as {inv.role}
              </p>
            </div>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => decline.mutate(inv.id)}
              disabled={accept.isPending || decline.isPending}
            >
              <X /> Decline
            </Button>
            <Button size="sm" onClick={() => accept.mutate(inv.id)} disabled={accept.isPending || decline.isPending}>
              <Check /> Accept
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}

export default TeamPage;
