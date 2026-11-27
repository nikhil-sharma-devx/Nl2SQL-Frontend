import { useEffect, useMemo } from 'react';
import { handleApiError } from '../api/client';
import { useConnections } from '../context/ConnectionContext';
import { useVisualizeSchema } from './useVisualizeSchema';

const CACHE_KEY = 'nl2sql_schema_graph_cache';

interface SchemaCache {
  connectionId: string;
  schema: any;
}

function saveSchemaCache(connectionId: string, schema: any) {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify({ connectionId, schema }));
  } catch {
    // quota exceeded or private mode — ignore silently
  }
}

function loadSchemaCache(connectionId: string | null): SchemaCache | null {
  if (!connectionId) return null;
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    const cache = raw ? (JSON.parse(raw) as SchemaCache) : null;
    return cache?.connectionId === connectionId && cache.schema?.tables ? cache : null;
  } catch {
    return null;
  }
}

export interface UseSchemaGraphDataResult {
  schema: any;
  loading: boolean;
  error: string | null;
  staleWarning: string | null;
  refetch: () => void;
}

/**
 * Shared schema-graph data source for both the 2D (@xyflow/react) and 3D
 * (react-three-fiber) renderers, so they never drift. Backed by the same
 * connection-keyed query as the visual builder (`useVisualizeSchema`), so a
 * connection switch or schema sync redraws the graph. If loading fails, the
 * last graph loaded FOR THE SAME CONNECTION is shown with a stale warning —
 * never another connection's tables.
 */
export function useSchemaGraphData(): UseSchemaGraphDataResult {
  const { activeConnectionId } = useConnections();
  const q = useVisualizeSchema();

  useEffect(() => {
    if (q.data?.tables && activeConnectionId) saveSchemaCache(activeConnectionId, q.data);
  }, [q.data, activeConnectionId]);

  const fallback = useMemo(
    () => (q.isError && !q.data ? loadSchemaCache(activeConnectionId) : null),
    [q.isError, q.data, activeConnectionId],
  );

  const err = q.error as { code?: string; message?: string } | null;
  const isTimeout = err?.code === 'ECONNABORTED' || /timeout/i.test(err?.message ?? '');

  return {
    schema: q.data ?? fallback?.schema ?? null,
    loading: q.isLoading,
    error:
      q.isError && !fallback
        ? isTimeout
          ? 'Database is taking too long to respond. Please check your connection and try again.'
          : handleApiError(q.error) || 'Failed to load schema.'
        : null,
    staleWarning: fallback ? 'Unable to load the latest schema — showing previously loaded data.' : null,
    refetch: () => void q.refetch(),
  };
}
