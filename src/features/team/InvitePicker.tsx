/**
 * InvitePicker — admin control for inviting people into a workspace.
 *
 * Lists verified accounts from the directory as soon as it's focused (people
 * on your email domain; admins see everyone), narrows as you type, and marks
 * who is already a member or invited. Typing someone's full email finds them
 * on any domain. Inviting sends an invitation they accept or decline in-app.
 */
import { useEffect, useId, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2, UserPlus } from 'lucide-react';
import { inviteToWorkspace, searchDirectory, type WorkspaceRole } from '@/api/client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { toast } from '@/components/ui/toast';
import { useAuth } from '@/context/AuthContext';

const ROLE_OPTIONS: { value: WorkspaceRole; label: string }[] = [
  { value: 'member', label: 'Member' },
  { value: 'editor', label: 'Editor' },
  { value: 'admin', label: 'Admin' },
];

function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = window.setTimeout(() => setV(value), ms);
    return () => window.clearTimeout(t);
  }, [value, ms]);
  return v;
}

const looksLikeEmail = (q: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(q.trim());

export default function InvitePicker({ workspaceId }: { workspaceId: string }) {
  const qc = useQueryClient();
  const { user } = useAuth();
  const isPlatformAdmin = Boolean(user?.is_admin);
  const listId = useId();
  const [query, setQuery] = useState('');
  const [role, setRole] = useState<WorkspaceRole>('member');
  const [open, setOpen] = useState(false);
  const q = useDebounced(query.trim(), 250);

  const peopleQ = useQuery({
    queryKey: ['directory', workspaceId, q],
    queryFn: () => searchDirectory(q, workspaceId),
    enabled: open,
    staleTime: 30_000,
  });

  const invite = useMutation({
    mutationFn: (email: string) => inviteToWorkspace(workspaceId, email, role),
    onSuccess: (inv) => {
      setQuery('');
      qc.invalidateQueries({ queryKey: ['workspace', workspaceId] });
      qc.invalidateQueries({ queryKey: ['directory', workspaceId] });
      toast({
        title: `Invitation sent to ${inv.invitee_email}`,
        description: `They'll join as ${inv.role} once they accept.`,
        variant: 'success',
      });
    },
  });

  const people = peopleQ.data ?? [];

  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor={`${listId}-search`}>Invite people</Label>
      <div className="flex flex-wrap gap-2">
        <Input
          id={`${listId}-search`}
          className="min-w-[220px] flex-1"
          placeholder="Search by name or email, or type a full email"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onFocus={() => setOpen(true)}
          aria-controls={listId}
          aria-expanded={open}
          autoComplete="off"
        />
        <Select aria-label="Role for new invitations" value={role} onChange={(e) => setRole(e.target.value as WorkspaceRole)}>
          {ROLE_OPTIONS.map((r) => (
            <option key={r.value} value={r.value}>{r.label}</option>
          ))}
        </Select>
      </div>
      <p className="text-xs text-muted-foreground">
        {isPlatformAdmin
          ? 'As an admin you can see every verified account.'
          : 'You see verified accounts on your email domain. To invite someone else, type their full email address.'}
      </p>

      {open && (
        <div id={listId} className="max-h-72 overflow-y-auto rounded-lg border border-border bg-card custom-scrollbar">
          {peopleQ.isLoading ? (
            <p className="flex items-center gap-2 px-4 py-3 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" /> Finding people…
            </p>
          ) : people.length === 0 ? (
            <p className="px-4 py-3 text-sm text-muted-foreground">
              {q
                ? looksLikeEmail(q)
                  ? 'No verified Vectrix account uses that email. Ask them to finish signing up first.'
                  : 'No one on your domain matches. Try a full email address.'
                : 'No other verified accounts on your email domain yet.'}
            </p>
          ) : (
            <ul className="divide-y divide-border">
              {people.map((p) => (
                <li key={p.user_id} className="flex items-center gap-3 px-4 py-2">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm text-foreground">{p.full_name || p.email}</p>
                    {p.full_name && <p className="truncate text-xs text-muted-foreground">{p.email}</p>}
                  </div>
                  {p.status === 'member' ? (
                    <Badge variant="secondary">Member</Badge>
                  ) : p.status === 'invited' ? (
                    <Badge variant="secondary">Invited</Badge>
                  ) : (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={invite.isPending}
                      onClick={() => invite.mutate(p.email)}
                    >
                      <UserPlus /> Invite
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
