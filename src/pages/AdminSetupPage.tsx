/**
 * AdminSetupPage — one-time owner setup for Vectrix.
 *
 * While no owner exists, any signed-in user who enters the server's
 * ADMIN_SETUP_TOKEN becomes the owner (and an admin). The backend enforces
 * every rule (token, single owner, rate limit); this page only reflects the
 * status. Once an owner exists the page just says so.
 */
import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { KeyRound } from 'lucide-react';
import { adminClaimOwner, adminGetSetupStatus, handleApiError } from '@/api/client';
import { useAuth } from '@/context/AuthContext';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { FormMessage } from '@/components/ui/form-message';
import { Skeleton } from '@/components/ui/skeleton';
import { EmptyState } from '@/components/ui/empty-state';
import { toast } from '@/components/ui/toast';

const AdminSetupPage = () => {
  const { user, refreshUser } = useAuth();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [token, setToken] = useState('');
  const statusQ = useQuery({ queryKey: ['admin-setup'], queryFn: adminGetSetupStatus, staleTime: 0 });

  const claim = useMutation({
    mutationFn: () => adminClaimOwner(token.trim()),
    onSuccess: async () => {
      await refreshUser();
      qc.invalidateQueries({ queryKey: ['admin-setup'] });
      toast({ title: 'You are now the owner of Vectrix', variant: 'success' });
      navigate('/admin', { replace: true });
    },
  });

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (token.trim()) claim.mutate();
  };

  if (statusQ.isLoading) return <Skeleton className="mx-auto h-64 w-full max-w-lg" />;
  const status = statusQ.data;

  if (!status?.needs_setup) {
    return (
      <EmptyState
        icon={KeyRound}
        title="Admin is already set up"
        description={
          user?.is_admin
            ? 'Manage admins from Admin → Admins.'
            : 'An owner already exists. Ask an admin if you need admin access.'
        }
      />
    );
  }

  if (!status.enabled) {
    return (
      <EmptyState
        icon={KeyRound}
        title="Admin setup is turned off"
        description="Set ADMIN_SETUP_TOKEN in the server's environment and restart it, then come back here."
      />
    );
  }

  return (
    <div className="mx-auto w-full max-w-lg">
      <form onSubmit={onSubmit} className="flex flex-col gap-5 rounded-lg border border-border bg-card p-6">
        <div>
          <h2 className="text-lg font-semibold">Claim the owner account</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Vectrix has no admin yet. Enter the setup token from the server's <code>ADMIN_SETUP_TOKEN</code> to
            make <span className="text-foreground">{user?.email}</span> the owner. The owner can add admins and is
            the only account that can remove them. This works once.
          </p>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="setup-token">Setup token</Label>
          <Input
            id="setup-token"
            type="password"
            autoComplete="off"
            value={token}
            onChange={(e) => setToken(e.target.value)}
            aria-invalid={claim.isError || undefined}
            aria-describedby={claim.isError ? 'setup-token-error' : undefined}
          />
          {claim.isError && <FormMessage id="setup-token-error">{handleApiError(claim.error)}</FormMessage>}
        </div>
        <Button type="submit" disabled={!token.trim() || claim.isPending} className="self-start">
          {claim.isPending ? 'Claiming…' : 'Become owner'}
        </Button>
      </form>
    </div>
  );
};

export default AdminSetupPage;
