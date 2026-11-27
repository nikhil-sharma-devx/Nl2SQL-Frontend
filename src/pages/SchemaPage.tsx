import { useState, useCallback, useEffect, useMemo } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Upload,
  FileJson,
  Check,
  AlertCircle,
  Loader2,
  Database,
  Trash2,
  RefreshCw,
  Pin,
  PinOff,
  Plus,
  Search,
  ChevronDown,
  ChevronRight,
  Sparkles,
  Table2,
  Lightbulb,
} from 'lucide-react';
import {
  uploadSchema,
  handleApiError,
  getFavoritedTables,
  pinTable,
  unpinTable,
  updatePinnedTable,
  getSchemaTables,
  syncSchema,
  listDatabaseSchemas,
  setTableDescription,
  markTablesSeen,
  type FavoritedTable,
  type IngestResponse,
  type SchemaSyncResponse,
  type CatalogTable,
  type SchemaTablesResponse,
} from '../api/client';
import { useSchema } from '../hooks/useSchema';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';
import { SchemaExplanationDialog } from '../components/SchemaExplanationDialog';
import ConnectionsManager from '../features/connections/ConnectionsManager';
import { useConnections } from '../context/ConnectionContext';

// ── Pinned Tables Section ─────────────────────────────────────────────────────

function PinnedTablesSection() {
  const queryClient = useQueryClient();
  const [tableName, setTableName] = useState('');
  const [schemaName, setSchemaName] = useState('');
  const [note, setNote] = useState('');
  const [addError, setAddError] = useState('');
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editNote, setEditNote] = useState('');

  const { data: tables, isLoading } = useQuery<FavoritedTable[]>({
    queryKey: ['favorited-tables'],
    queryFn: getFavoritedTables,
  });

  const pinMutation = useMutation({
    mutationFn: () => pinTable({
      table_name: tableName.trim(),
      schema_name: schemaName.trim() || undefined,
      note: note.trim() || undefined,
    }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['favorited-tables'] });
      setTableName(''); setSchemaName(''); setNote(''); setAddError('');
    },
    onError: (err) => setAddError(handleApiError(err)),
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, note }: { id: number; note: string }) => updatePinnedTable(id, note || null),
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: ['favorited-tables'] }); setEditingId(null); },
  });

  const unpinMutation = useMutation({
    mutationFn: (id: number) => unpinTable(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['favorited-tables'] }),
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2.5">
          <Pin className="h-5 w-5 text-warning-text" />
          Pinned Tables
        </CardTitle>
        <CardDescription>
          Tables pinned here are included as retrieval hints in every query, so the AI prioritises them when relevant.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {/* Add form */}
        <div className="rounded-xl border border-border bg-background/50 p-4 space-y-3">
          <p className="text-xs font-medium text-muted-foreground">Pin a Table</p>
          <div className="flex gap-2">
            <Input
              placeholder="Table name *"
              value={tableName}
              onChange={e => setTableName(e.target.value)}
              className="flex-1"
            />
            <Input
              placeholder="Schema (optional)"
              value={schemaName}
              onChange={e => setSchemaName(e.target.value)}
              className="w-36"
            />
          </div>
          <Input
            placeholder="Note (optional)"
            value={note}
            onChange={e => setNote(e.target.value)}
          />
          {addError && <p className="text-xs text-destructive">{addError}</p>}
          <Button
            size="sm"
            onClick={() => pinMutation.mutate()}
            disabled={!tableName.trim() || pinMutation.isPending}
          >
            <Plus className="h-3.5 w-3.5" />
            {pinMutation.isPending ? 'Pinning…' : 'Pin Table'}
          </Button>
        </div>

        {/* List */}
        {isLoading ? (
          <div className="space-y-2">
            {[1, 2].map(i => <div key={i} className="h-12 animate-pulse rounded-lg border border-border bg-card/40" />)}
          </div>
        ) : !tables || tables.length === 0 ? (
          <p className="text-sm text-muted-foreground">No tables pinned yet.</p>
        ) : (
          <div className="space-y-2">
            {tables.map(t => (
              <div key={t.id} className="glass-card rounded-lg px-3 py-2.5">
                {editingId === t.id ? (
                  <div className="flex items-center gap-2">
                    <Input
                      value={editNote}
                      onChange={e => setEditNote(e.target.value)}
                      placeholder="Note"
                      className="flex-1 h-8 text-sm"
                    />
                    <Button size="sm" className="h-8" onClick={() => updateMutation.mutate({ id: t.id, note: editNote })}>
                      Save
                    </Button>
                    <Button size="sm" variant="outline" className="h-8" onClick={() => setEditingId(null)}>
                      Cancel
                    </Button>
                  </div>
                ) : (
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-foreground font-mono">
                        {t.schema_name ? `${t.schema_name}.` : ''}{t.table_name}
                      </p>
                      {t.note && <p className="text-xs text-muted-foreground">{t.note}</p>}
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        onClick={() => { setEditingId(t.id); setEditNote(t.note ?? ''); }}
                        className="rounded-lg p-1.5 text-muted-foreground hover:text-foreground hover:bg-foreground/5 transition-colors text-xs"
                        title="Edit note"
                      >
                        Edit note
                      </button>
                      <button
                        onClick={() => unpinMutation.mutate(t.id)}
                        disabled={unpinMutation.isPending}
                        className="rounded-lg p-1.5 text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-colors"
                        title="Unpin"
                      >
                        <PinOff className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

// ── Schema Tables Section (catalog browser) ───────────────────────────────────

const SOURCE_META: Record<string, { label: string; variant: 'default' | 'info' | 'violet' | 'secondary' }> = {
  reflected: { label: 'Auto-generated', variant: 'info' },
  uploaded: { label: 'Uploaded', variant: 'violet' },
  merged: { label: 'Merged', variant: 'default' },
};

function SchemaTablesSection() {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [expanded, setExpanded] = useState<Set<number>>(new Set());
  const [editingDesc, setEditingDesc] = useState<Record<number, string>>({});
  const [explain, setExplain] = useState<{ table: string; column?: string | null } | null>(null);

  const { data, isLoading, isFetching } = useQuery<SchemaTablesResponse>({
    queryKey: ['schema-tables'],
    queryFn: () => getSchemaTables(),
    refetchInterval: 60_000, // "new table appears automatically"
    refetchOnWindowFocus: true,
  });

  const { data: favorites } = useQuery<FavoritedTable[]>({
    queryKey: ['favorited-tables'],
    queryFn: getFavoritedTables,
  });

  const favByName = useMemo(() => {
    const m = new Map<string, number>();
    (favorites ?? []).forEach(f => m.set(f.table_name, f.id));
    return m;
  }, [favorites]);

  const invalidatePins = () => {
    queryClient.invalidateQueries({ queryKey: ['favorited-tables'] });
    queryClient.invalidateQueries({ queryKey: ['schema-tables'] });
  };

  const syncMutation = useMutation({
    mutationFn: () => syncSchema(),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['schema-tables'] });
      queryClient.invalidateQueries({ queryKey: ['schemaStatus'] });
      queryClient.invalidateQueries({ queryKey: ['schema-visualize'] });
      queryClient.invalidateQueries({ queryKey: ['db-schemas'] });
    },
  });

  const pinMutation = useMutation({
    mutationFn: (t: CatalogTable) => pinTable({ table_name: t.table_name, schema_name: t.schema_name }),
    onSuccess: invalidatePins,
  });
  const unpinMutation = useMutation({
    mutationFn: (favId: number) => unpinTable(favId),
    onSuccess: invalidatePins,
  });
  const descMutation = useMutation({
    mutationFn: ({ id, text }: { id: number; text: string }) => setTableDescription(id, text.trim() || null),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['schema-tables'] }),
  });
  const seenMutation = useMutation({
    mutationFn: (ids: number[]) => markTablesSeen(ids),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['schema-tables'] }),
  });

  const toggleExpand = (t: CatalogTable) => {
    setExpanded(prev => {
      const next = new Set(prev);
      if (next.has(t.id)) {
        next.delete(t.id);
      } else {
        next.add(t.id);
        if (t.is_new) seenMutation.mutate([t.id]);
      }
      return next;
    });
  };

  const togglePin = (t: CatalogTable) => {
    const favId = favByName.get(t.table_name);
    if (t.pinned && favId != null) unpinMutation.mutate(favId);
    else if (!t.pinned) pinMutation.mutate(t);
  };

  const tables = data?.tables ?? [];
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return tables;
    return tables.filter(
      t =>
        t.table_name.toLowerCase().includes(q) ||
        t.columns.some(c => c.name.toLowerCase().includes(q)),
    );
  }, [tables, search]);

  const src = SOURCE_META[data?.source ?? 'reflected'] ?? SOURCE_META.reflected;

  return (
    <Card id="schema-tables-card">
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <CardTitle className="flex items-center gap-2.5">
              <Table2 className="h-5 w-5 text-success-text" />
              Tables
            </CardTitle>
            <CardDescription className="mt-1 flex flex-wrap items-center gap-2">
              <Badge variant={src.variant}>{src.label}</Badge>
              {data?.last_synced_at && (
                <span className="text-xs text-muted-foreground">
                  Synced {new Date(data.last_synced_at).toLocaleString()}
                </span>
              )}
              {isFetching && <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" />}
            </CardDescription>
          </div>
          <Button
            size="sm"
            onClick={() => syncMutation.mutate()}
            disabled={syncMutation.isPending}
            className="border border-primary/30 bg-primary/15 text-primary shadow-none hover:bg-primary/25"
          >
            {syncMutation.isPending ? (
              <><Loader2 className="h-4 w-4 animate-spin" /> Syncing…</>
            ) : (
              <><RefreshCw className="h-4 w-4" /> Sync now</>
            )}
          </Button>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {syncMutation.isError && (
          <p className="text-xs text-destructive">{handleApiError(syncMutation.error)}</p>
        )}

        {/* Search */}
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder="Search tables or columns…"
            value={search}
            onChange={e => setSearch(e.target.value)}
            className="pl-9"
          />
        </div>

        {isLoading ? (
          <div className="space-y-2">
            {[1, 2, 3].map(i => (
              <div key={i} className="h-12 animate-pulse rounded-lg border border-border bg-card/40" />
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="rounded-xl border border-dashed border-border bg-background/40 p-6 text-center">
            <p className="text-sm text-muted-foreground">
              {tables.length === 0
                ? 'No tables yet. Click "Sync now" to reflect your database, or upload a schema below.'
                : 'No tables match your search.'}
            </p>
          </div>
        ) : (
          <div className="space-y-2">
            {filtered.map(t => {
              const isOpen = expanded.has(t.id);
              return (
                <div
                  key={t.id}
                  className={cn(
                    'glass-card rounded-lg transition-colors',
                    isOpen && 'border-primary/30 bg-primary/[0.04]',
                  )}
                >
                  <div className="flex items-center gap-2 px-3 py-2.5">
                    <button
                      onClick={() => toggleExpand(t)}
                      className="flex min-w-0 flex-1 items-center gap-2 text-left"
                      title={isOpen ? 'Collapse' : 'Expand columns'}
                    >
                      {isOpen ? (
                        <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" />
                      ) : (
                        <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
                      )}
                      <span className="truncate font-mono text-sm font-semibold text-foreground">
                        {t.schema_name && t.schema_name !== 'public' ? `${t.schema_name}.` : ''}
                        {t.table_name}
                      </span>
                      {t.is_new && (
                        <Badge variant="default" className="shrink-0">
                          <Sparkles className="h-3 w-3" /> New
                        </Badge>
                      )}
                      <Badge variant={t.source === 'uploaded' ? 'violet' : 'secondary'} className="shrink-0">
                        {t.source}
                      </Badge>
                      <span className="shrink-0 text-xs text-muted-foreground">
                        {t.columns.length} col{t.columns.length === 1 ? '' : 's'}
                      </span>
                    </button>
                    <button
                      onClick={() => setExplain({ table: t.table_name })}
                      className="shrink-0 rounded-lg p-1.5 text-muted-foreground transition-colors hover:bg-success-bg hover:text-success-text"
                      title="Explain this table"
                    >
                      <Lightbulb className="h-4 w-4" />
                    </button>
                    <button
                      onClick={() => togglePin(t)}
                      disabled={pinMutation.isPending || unpinMutation.isPending}
                      className={cn(
                        'shrink-0 rounded-lg p-1.5 transition-colors',
                        t.pinned
                          ? 'text-warning-text hover:bg-warning-bg'
                          : 'text-muted-foreground hover:bg-foreground/5 hover:text-foreground',
                      )}
                      title={t.pinned ? 'Unpin table' : 'Pin table'}
                    >
                      {t.pinned ? <Pin className="h-4 w-4 fill-current" /> : <PinOff className="h-4 w-4" />}
                    </button>
                  </div>

                  {isOpen && (
                    <div className="space-y-3 border-t border-border px-3 py-3">
                      {/* Columns */}
                      <div className="overflow-x-auto custom-scrollbar">
                        <table className="w-full text-left text-xs">
                          <thead>
                            <tr className="text-muted-foreground">
                              <th className="px-2 py-1 font-semibold">Column</th>
                              <th className="px-2 py-1 font-semibold">Type</th>
                              <th className="px-2 py-1 font-semibold">Keys</th>
                              <th className="px-2 py-1 font-semibold sr-only">Explain</th>
                            </tr>
                          </thead>
                          <tbody>
                            {t.columns.map(c => (
                              <tr key={c.name} className="border-t border-border/60">
                                <td className="px-2 py-1 font-mono text-foreground">{c.name}</td>
                                <td className="px-2 py-1 font-mono text-muted-foreground">{c.data_type}</td>
                                <td className="px-2 py-1">
                                  <span className="flex flex-wrap gap-1">
                                    {c.primary_key && <Badge variant="warning">PK</Badge>}
                                    {c.foreign_key && <Badge variant="info">FK → {c.foreign_key}</Badge>}
                                    {!c.nullable && <Badge variant="secondary">NOT NULL</Badge>}
                                  </span>
                                </td>
                                <td className="px-2 py-1 text-right">
                                  <button
                                    onClick={() => setExplain({ table: t.table_name, column: c.name })}
                                    className="rounded p-1 text-muted-foreground transition-colors hover:bg-success-bg hover:text-success-text"
                                    title={`Explain ${c.name}`}
                                  >
                                    <Lightbulb className="h-3.5 w-3.5" />
                                  </button>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>

                      {/* Editable description */}
                      <div className="space-y-2">
                        <Label className="normal-case text-xs">Description</Label>
                        <Textarea
                          value={editingDesc[t.id] ?? t.description ?? ''}
                          onChange={e => setEditingDesc(prev => ({ ...prev, [t.id]: e.target.value }))}
                          placeholder="Add a business description to help the assistant…"
                          rows={2}
                          className="text-sm"
                        />
                        <div className="flex items-center gap-2">
                          <Button
                            size="sm"
                            className="h-8"
                            disabled={descMutation.isPending}
                            onClick={() => descMutation.mutate({ id: t.id, text: editingDesc[t.id] ?? t.description ?? '' })}
                          >
                            {descMutation.isPending ? 'Saving…' : 'Save description'}
                          </Button>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </CardContent>

      <SchemaExplanationDialog
        table={explain?.table ?? null}
        column={explain?.column ?? null}
        open={!!explain}
        onOpenChange={(o) => {
          if (!o) setExplain(null);
        }}
      />
    </Card>
  );
}

const SchemaPage = () => {
  const queryClient = useQueryClient();
  const [dragActive, setDragActive] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [resetExisting, setResetExisting] = useState(false);
  const [uploadResult, setUploadResult] = useState<IngestResponse | null>(null);

  const [refreshResult, setRefreshResult] = useState<SchemaSyncResponse | null>(null);
  const { activeConnection } = useConnections();

  // Which schemas of the active connection's database to sync. Defaults to the
  // ones already synced, or (first sync) every schema that has tables.
  const schemasQ = useQuery({
    queryKey: ['db-schemas', activeConnection?.connection_id],
    queryFn: listDatabaseSchemas,
    enabled: Boolean(activeConnection),
    staleTime: 60_000,
    retry: false,
  });
  const [picked, setPicked] = useState<Set<string> | null>(null);
  useEffect(() => setPicked(null), [activeConnection?.connection_id]);
  const defaultPicked = useMemo(() => {
    const list = schemasQ.data ?? [];
    const synced = list.filter((x) => x.synced).map((x) => x.name);
    return new Set(synced.length ? synced : list.filter((x) => x.table_count > 0).map((x) => x.name));
  }, [schemasQ.data]);
  const selectedSchemas = picked ?? defaultPicked;
  const toggleSchema = (name: string) => {
    const next = new Set(selectedSchemas);
    if (next.has(name)) next.delete(name);
    else next.add(name);
    setPicked(next);
  };

  const { schemaStatus: status, isLoading: statusLoading, refetch: refetchStatus } = useSchema();

  const uploadMutation = useMutation({
    mutationFn: ({ file, reset }: { file: File; reset: boolean }) => uploadSchema(file, reset),
    onSuccess: (data) => {
      setUploadResult(data);
      setSelectedFile(null);
      queryClient.invalidateQueries({ queryKey: ['schemaStatus'] });
      queryClient.invalidateQueries({ queryKey: ['schema-tables'] });
    },
  });

  // Connection-aware: reflects the ACTIVE connection (the old /schema/refresh
  // re-ingested the server default DB, so the default tables always showed).
  const refreshMutation = useMutation({
    // With a schema list: exactly the ticked schemas. Without one (listing
    // failed, e.g. not PostgreSQL): let the server pick.
    mutationFn: () => syncSchema(schemasQ.data ? [...selectedSchemas] : undefined),
    onSuccess: (data) => {
      setRefreshResult(data);
      setPicked(null);
      queryClient.invalidateQueries({ queryKey: ['schemaStatus'] });
      queryClient.invalidateQueries({ queryKey: ['schema-tables'] });
      queryClient.invalidateQueries({ queryKey: ['db-schemas'] });
      queryClient.invalidateQueries({ queryKey: ['schema-visualize'] });
      refetchStatus();
    },
  });

  const handleDrag = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.type === 'dragenter' || e.type === 'dragover') {
      setDragActive(true);
    } else if (e.type === 'dragleave') {
      setDragActive(false);
    }
  }, []);

  const handleDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      const file = e.dataTransfer.files[0];
      if (file.type === 'application/json' || file.name.endsWith('.json')) {
        setSelectedFile(file);
        setUploadResult(null);
      }
    }
  }, []);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      setSelectedFile(e.target.files[0]);
      setUploadResult(null);
    }
  };

  const handleUpload = () => {
    if (selectedFile) {
      uploadMutation.mutate({ file: selectedFile, reset: resetExisting });
    }
  };

  const handleClear = () => {
    setSelectedFile(null);
    setUploadResult(null);
    uploadMutation.reset();
  };

  return (
    <div className="mx-auto w-full max-w-4xl space-y-6 pb-6">
      {/* Page Header */}
      <div>
        <h1 className="font-display text-3xl font-bold tracking-tight text-foreground">Schema Management</h1>
        <p className="mt-1 text-muted-foreground">
          Manage your database connection, upload schema files, or sync the live schema directly.
        </p>
      </div>

      {/* Database Connections (multiple per user) */}
      <ConnectionsManager />

      {/* Sync Live Schema */}
      <Card id="sync-schema-card">
        <CardHeader>
          <CardTitle className="flex items-center gap-2.5">
            <RefreshCw className="h-5 w-5 text-primary" />
            Sync Live Schema
          </CardTitle>
          <CardDescription>
            Reflect tables and views from the active connection
            {activeConnection ? (
              <>
                {' '}(<span className="font-medium text-foreground">{activeConnection.name}</span>)
              </>
            ) : null}{' '}
            into its schema catalog and search index. Only names, columns and keys are read, never rows. Switch
            connections above to sync a different database.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {schemasQ.isLoading ? (
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" /> Loading schemas…
            </p>
          ) : schemasQ.isError ? (
            <p className="text-sm text-muted-foreground">
              Couldn&apos;t list this database&apos;s schemas ({handleApiError(schemasQ.error)}). Syncing will use the
              server&apos;s default choice.
            </p>
          ) : schemasQ.data && schemasQ.data.length > 0 ? (
            <fieldset className="space-y-2">
              <div className="flex items-center justify-between gap-3">
                <legend className="text-sm font-medium text-foreground">
                  Schemas to sync{' '}
                  <span className="font-normal text-muted-foreground">
                    ({selectedSchemas.size} of {schemasQ.data.length})
                  </span>
                </legend>
                <div className="flex gap-1">
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => setPicked(new Set(schemasQ.data!.map((x) => x.name)))}
                  >
                    All
                  </Button>
                  <Button type="button" size="sm" variant="ghost" onClick={() => setPicked(new Set())}>
                    None
                  </Button>
                </div>
              </div>
              <ul className="max-h-60 divide-y divide-border overflow-y-auto rounded-lg border border-border custom-scrollbar">
                {schemasQ.data.map((x) => (
                  <li key={x.name}>
                    <label className="flex cursor-pointer items-center gap-3 px-3 py-2 text-sm hover:bg-accent/50">
                      <input
                        type="checkbox"
                        className="h-4 w-4 accent-primary"
                        checked={selectedSchemas.has(x.name)}
                        onChange={() => toggleSchema(x.name)}
                      />
                      <span className="min-w-0 flex-1 truncate font-mono text-[13px]">{x.name}</span>
                      {x.synced && <Badge variant="secondary">Synced</Badge>}
                      <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                        {x.table_count} table{x.table_count === 1 ? '' : 's'}
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
              <p className="text-xs text-muted-foreground">
                Unticking a synced schema removes its tables from the catalog on the next sync.
              </p>
            </fieldset>
          ) : null}
          <Button
            id="refresh-schema-btn"
            onClick={() => {
              setRefreshResult(null);
              refreshMutation.mutate();
            }}
            disabled={refreshMutation.isPending || (Boolean(schemasQ.data?.length) && selectedSchemas.size === 0)}
            className="border border-primary/30 bg-primary/15 from-transparent to-transparent text-primary shadow-none hover:bg-primary/25"
          >
            {refreshMutation.isPending ? (
              <><Loader2 className="h-4 w-4 animate-spin" /> Refreshing Schema…</>
            ) : (
              <>
                <RefreshCw className="h-4 w-4" />{' '}
                {schemasQ.data?.length
                  ? `Sync ${selectedSchemas.size} schema${selectedSchemas.size === 1 ? '' : 's'}`
                  : 'Refresh Schema from Live DB'}
              </>
            )}
          </Button>

          {refreshResult && (
            <div className="mt-6 rounded-xl border border-primary/20 bg-primary/10 p-4">
              <div className="mb-2 flex items-center gap-2">
                <Check className="h-5 w-5 text-primary" />
                <span className="font-medium text-primary">Schema Refreshed</span>
              </div>
              <p className="text-sm text-primary/80">{refreshResult.message}</p>
              <p className="mt-1 text-sm text-primary/80">
                <strong className="text-primary">{refreshResult.total_tables}</strong> table
                {refreshResult.total_tables === 1 ? '' : 's'} found
                {refreshResult.new_tables.length > 0 ? `, ${refreshResult.new_tables.length} new` : ''}
              </p>
            </div>
          )}

          {refreshMutation.isError && (
            <div className="mt-6 rounded-xl border border-destructive-border bg-destructive-bg p-4">
              <div className="mb-2 flex items-center gap-2">
                <AlertCircle className="h-5 w-5 text-destructive-text" />
                <span className="font-medium text-destructive-text">Refresh Failed</span>
              </div>
              <p className="text-sm text-destructive-text/80">{handleApiError(refreshMutation.error)}</p>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Schema Status */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2.5">
            <Database className="h-5 w-5 text-info-text" />
            Schema Status
          </CardTitle>
        </CardHeader>
        <CardContent>
          {statusLoading ? (
            <div className="flex items-center gap-2 text-muted-foreground">
              <Loader2 className="h-5 w-5 animate-spin" />
              Loading status…
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="glass-card card-lift rounded-xl p-4 cursor-default">
                <p className=" text-[11px] font-medium text-muted-foreground">Chunks Stored</p>
                <p className="mt-1 font-display text-3xl font-bold text-foreground">{status?.chunks_stored || 0}</p>
              </div>
              <div className="glass-card card-lift rounded-xl p-4 cursor-default">
                <p className=" text-[11px] font-medium text-muted-foreground">Vector Store</p>
                <div className="mt-1 flex items-center gap-2">
                  {status?.vector_store_ready ? (
                    <><Check className="h-5 w-5 text-primary" /><span className="font-medium text-primary">Ready</span></>
                  ) : (
                    <><AlertCircle className="h-5 w-5 text-warning-text" /><span className="font-medium text-warning-text">Not Ready</span></>
                  )}
                </div>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Tables (catalog browser) */}
      <SchemaTablesSection />

      {/* Upload Schema */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2.5">
            <Upload className="h-5 w-5 text-info-text" />
            Upload Schema
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div
            onDragEnter={handleDrag}
            onDragLeave={handleDrag}
            onDragOver={handleDrag}
            onDrop={handleDrop}
            className={cn(
              'rounded-2xl border-2 border-dashed p-8 text-center transition-all duration-300',
              dragActive
                ? 'border-info-text bg-info-bg shadow-[inset_0_0_20px_var(--info-border)]'
                : 'border-border hover:border-info-text/50 hover:bg-foreground/[0.02]',
            )}
          >
            <input type="file" accept=".json,application/json" onChange={handleFileChange} className="hidden" id="schema-file" />
            <label htmlFor="schema-file" className="flex cursor-pointer flex-col items-center">
              <div className={cn('mb-4 flex h-16 w-16 items-center justify-center rounded-2xl transition-colors', dragActive ? 'bg-info-bg text-info-text' : 'bg-foreground/[0.04] text-muted-foreground')}>
                <FileJson className="h-8 w-8" />
              </div>
              <p className="mb-1 font-medium text-foreground/85">{selectedFile ? selectedFile.name : 'Drop your schema JSON file here'}</p>
              <p className="text-sm text-muted-foreground/80">{selectedFile ? `${(selectedFile.size / 1024).toFixed(2)} KB` : 'or click to browse'}</p>
            </label>
          </div>

          <label htmlFor="reset-schema" className="mt-6 flex cursor-pointer select-none items-center gap-3">
            <span className="relative flex items-center">
              <input
                type="checkbox"
                id="reset-schema"
                checked={resetExisting}
                onChange={(e) => setResetExisting(e.target.checked)}
                className="peer h-5 w-5 cursor-pointer appearance-none rounded border border-border bg-background/60 transition-colors checked:border-destructive checked:bg-destructive"
              />
              <Check className="pointer-events-none absolute left-0.5 top-0.5 h-3.5 w-3.5 text-foreground opacity-0 peer-checked:opacity-100" />
            </span>
            <span className="text-sm text-muted-foreground">Reset existing schema (removes all current schema data)</span>
          </label>

          <div className="mt-6 flex items-center gap-3">
            <Button
              onClick={handleUpload}
              disabled={!selectedFile || uploadMutation.isPending}
              className="border border-info-border bg-info-bg text-info-text shadow-none hover:bg-info-text/20"
            >
              {uploadMutation.isPending ? (
                <><Loader2 className="h-4 w-4 animate-spin" /> Uploading…</>
              ) : (
                <><Upload className="h-4 w-4" /> Upload Schema</>
              )}
            </Button>
            {selectedFile && (
              <Button variant="outline" onClick={handleClear} disabled={uploadMutation.isPending}>
                <Trash2 className="h-4 w-4" /> Clear
              </Button>
            )}
          </div>

          {uploadResult && (
            <div className="mt-6 rounded-xl border border-primary/20 bg-primary/10 p-4">
              <div className="mb-2 flex items-center gap-2">
                <Check className="h-5 w-5 text-primary" />
                <span className="font-medium text-primary">Upload Successful</span>
              </div>
              <p className="text-sm text-primary/80">{uploadResult.message}</p>
              <p className="mt-1 text-sm text-primary/80">
                Ingested <strong className="text-primary">{uploadResult.chunks_ingested}</strong> chunks
              </p>
            </div>
          )}

          {uploadMutation.isError && (
            <div className="mt-6 rounded-xl border border-destructive-border bg-destructive-bg p-4">
              <div className="mb-2 flex items-center gap-2">
                <AlertCircle className="h-5 w-5 text-destructive-text" />
                <span className="font-medium text-destructive-text">Upload Failed</span>
              </div>
              <p className="text-sm text-destructive-text/80">{handleApiError(uploadMutation.error)}</p>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Instructions */}
      <Card className="border-violet-border">
        <CardHeader>
          <CardTitle className="text-violet-text">Schema File Format</CardTitle>
          <CardDescription>
            The schema file should be a JSON file containing your database schema definition — table names, column definitions, and relationships.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <pre className="overflow-x-auto custom-scrollbar rounded-xl border border-border bg-background/70 p-4 font-mono text-xs text-violet-text/80 shadow-inner">
{`{
  "tables": [
    {
      "name": "users",
      "columns": [
        { "name": "id", "type": "INTEGER", "primary_key": true },
        { "name": "email", "type": "VARCHAR(255)" },
        { "name": "created_at", "type": "TIMESTAMP" }
      ]
    }
  ]
}`}
          </pre>
        </CardContent>
      </Card>

      {/* Pinned Tables */}
      <PinnedTablesSection />
    </div>
  );
};

export default SchemaPage;
