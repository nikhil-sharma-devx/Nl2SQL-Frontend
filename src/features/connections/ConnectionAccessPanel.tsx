/**
 * ConnectionAccessPanel — owner controls for one connection:
 *   - which workspace it's shared into (only workspaces you're an admin of), and
 *   - its access policy: an allow-list of tables and restricted columns.
 *
 * The backend enforces the policy on every execution path (schema hidden from
 * the model, SQL rejected, values redacted); this panel only edits it.
 */
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import {
  handleApiError,
  listWorkspaces,
  shareConnection,
  updateConnectionPolicy,
  type Connection,
} from '@/api/client';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { FormMessage } from '@/components/ui/form-message';
import { toast } from '@/components/ui/toast';

const toLines = (text: string): string[] =>
  Array.from(new Set(text.split(/[\n,]+/).map((s) => s.trim()).filter(Boolean)));

export default function ConnectionAccessPanel({ conn, onDone }: { conn: Connection; onDone: () => void }) {
  const qc = useQueryClient();
  const workspacesQ = useQuery({ queryKey: ['workspaces'], queryFn: listWorkspaces });
  const adminWorkspaces = (workspacesQ.data ?? []).filter((w) => w.role === 'admin');

  const [workspaceId, setWorkspaceId] = useState<string>(conn.workspace_id ?? '');
  const [tables, setTables] = useState((conn.allowed_tables ?? []).join('\n'));
  const [restricted, setRestricted] = useState((conn.restricted_columns ?? []).join('\n'));
  const [error, setError] = useState<string | null>(null);

  const save = useMutation({
    mutationFn: async () => {
      const tableList = toLines(tables);
      const columnList = toLines(restricted);
      const bad = columnList.find((c) => !/^[^.\s]+\.[^.\s]+$/.test(c));
      if (bad) throw new Error(`"${bad}" should be written as table.column, e.g. customers.email`);
      await updateConnectionPolicy(conn.connection_id, {
        allowed_tables: tableList.length ? tableList : null,
        restricted_columns: columnList,
      });
      if ((conn.workspace_id ?? '') !== workspaceId) {
        await shareConnection(conn.connection_id, workspaceId || null);
      }
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['connections'] });
      qc.invalidateQueries({ queryKey: ['workspaces'] });
      toast({ title: 'Access settings saved', variant: 'success' });
      onDone();
    },
    onError: (e) => setError(e instanceof Error && !('isAxiosError' in e) ? e.message : handleApiError(e)),
  });

  const id = conn.connection_id;
  const shareable = conn.has_dsn;

  return (
    <div className="mt-3 space-y-4 border-t border-border pt-4">
      <div className="space-y-1.5">
        <Label htmlFor={`share-${id}`}>Shared with</Label>
        {shareable ? (
          <>
            <Select id={`share-${id}`} value={workspaceId} onChange={(e) => setWorkspaceId(e.target.value)}>
              <option value="">Only me (private)</option>
              {adminWorkspaces.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name} ({w.member_count} {w.member_count === 1 ? 'member' : 'members'})
                </option>
              ))}
              {conn.workspace_id && !adminWorkspaces.some((w) => w.id === conn.workspace_id) && (
                <option value={conn.workspace_id}>{conn.workspace_name ?? 'Current workspace'}</option>
              )}
            </Select>
            <p className="text-xs text-muted-foreground">
              Members can query this connection with the restrictions below. You can share into workspaces where
              you&apos;re an admin — create one on the Team page.
            </p>
          </>
        ) : (
          <p className="text-xs text-muted-foreground">
            The built-in Server Default can&apos;t be shared. Add your own database connection to share it.
          </p>
        )}
      </div>

      <div className="space-y-1.5">
        <Label htmlFor={`tables-${id}`}>Tables the AI may use</Label>
        <Textarea
          id={`tables-${id}`}
          rows={3}
          placeholder={'Leave empty to allow every table, or list one per line:\norders\ncustomers'}
          value={tables}
          onChange={(e) => setTables(e.target.value)}
          className="font-mono text-[13px]"
        />
      </div>

      <div className="space-y-1.5">
        <Label htmlFor={`restricted-${id}`}>Restricted columns</Label>
        <Textarea
          id={`restricted-${id}`}
          rows={3}
          placeholder={'table.column, one per line:\ncustomers.email\nemployees.salary'}
          value={restricted}
          onChange={(e) => setRestricted(e.target.value)}
          className="font-mono text-[13px]"
        />
        <p className="text-xs text-muted-foreground">
          Restricted columns are hidden from the AI, rejected in any query that references them (even in a
          filter), and shown as “[restricted]” if they appear through <code className="font-mono">SELECT *</code>.
        </p>
      </div>

      <FormMessage>{error}</FormMessage>
      <div className="flex items-center gap-2">
        <Button size="sm" onClick={() => { setError(null); save.mutate(); }} disabled={save.isPending}>
          {save.isPending && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
          Save access settings
        </Button>
        <Button size="sm" variant="ghost" onClick={onDone} disabled={save.isPending}>
          Cancel
        </Button>
      </div>
    </div>
  );
}
