/**
 * useVisualizeSchema — the active connection's tables, columns and foreign keys
 * for the schema graph, the visual query builder and query autocomplete.
 *
 * Keyed by the active connection id, so switching connections loads that
 * connection's tables; ConnectionContext and every schema sync invalidate
 * `['schema-visualize']`, so a sync shows up without a page reload.
 *
 * Table `name` is how to write it in SQL: `orders` in `public`,
 * `sales.orders` in any other schema. Foreign keys are `<that name>.<column>`,
 * so split them with `splitColumnRef`, never on the first dot.
 */
import { useQuery } from '@tanstack/react-query';
import { getVisualizeSchema } from '../api/client';
import { useConnections } from '../context/ConnectionContext';

export const SCHEMA_VISUALIZE_KEY = 'schema-visualize';

export function useVisualizeSchema() {
  const { activeConnectionId } = useConnections();
  return useQuery({
    queryKey: [SCHEMA_VISUALIZE_KEY, activeConnectionId],
    queryFn: () => getVisualizeSchema(),
    enabled: Boolean(activeConnectionId),
    staleTime: 5 * 60_000,
    retry: (failures, err: unknown) => {
      // One retry on a timeout (cold pooled DB); other errors surface at once.
      const e = err as { code?: string; message?: string } | undefined;
      const timeout = e?.code === 'ECONNABORTED' || /timeout/i.test(e?.message ?? '');
      return timeout && failures < 1;
    },
  });
}

/**
 * Split `table.column` / `schema.table.column` into `[table, column]`, where
 * `table` keeps its schema prefix (`sales.orders`). Splits on the LAST dot.
 */
export function splitColumnRef(ref: string): [string, string] {
  const i = ref.lastIndexOf('.');
  return i < 0 ? [ref, ''] : [ref.slice(0, i), ref.slice(i + 1)];
}
