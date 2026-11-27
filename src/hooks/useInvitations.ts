/**
 * useInvitations — your pending team invitations, kept fresh for the
 * notification badge (polled every minute and on window focus).
 *
 * `useInvitationToasts` announces each invitation once per browser: ids that
 * were already announced are remembered per user in localStorage.
 */
import { useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { listMyInvitations, type WorkspaceInvitation } from '@/api/client';
import { useAuth } from '@/context/AuthContext';
import { toast } from '@/components/ui/toast';

export const MY_INVITATIONS_KEY = ['my-invitations'] as const;

export function useInvitations() {
  const { isAuthenticated } = useAuth();
  return useQuery<WorkspaceInvitation[]>({
    queryKey: MY_INVITATIONS_KEY,
    queryFn: listMyInvitations,
    enabled: isAuthenticated,
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
    staleTime: 15_000,
  });
}

const seenKey = (userId: string) => `nl2sql:announced-invitations:${userId}`;

function readSeen(userId: string): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem(seenKey(userId)) ?? '[]') as string[]);
  } catch {
    return new Set();
  }
}

export function useInvitationToasts(invitations: WorkspaceInvitation[] | undefined, userId: string | undefined) {
  useEffect(() => {
    if (!userId || !invitations?.length) return;
    const seen = readSeen(userId);
    const fresh = invitations.filter((i) => !seen.has(i.id));
    if (!fresh.length) return;
    for (const inv of fresh) {
      toast({
        title: `You're invited to join “${inv.workspace_name}”`,
        description: `${inv.invited_by_email ?? 'A teammate'} invited you as ${inv.role}. Accept or decline on the Team page.`,
        variant: 'info',
      });
      seen.add(inv.id);
    }
    try {
      // Keep only ids that are still pending so the list can't grow forever.
      const live = new Set(invitations.map((i) => i.id));
      localStorage.setItem(seenKey(userId), JSON.stringify([...seen].filter((id) => live.has(id))));
    } catch {
      // storage unavailable — worst case the toast repeats next session
    }
  }, [invitations, userId]);
}
