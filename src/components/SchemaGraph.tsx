import { useState, useEffect, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';

import {
  ReactFlow,
  MiniMap,
  Controls,
  Background,
  useNodesState,
  useEdgesState,
  MarkerType,
  Handle,
  Position,
  useStore,
  type Node,
  type Edge,
  type ReactFlowInstance,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { Loader2, RefreshCw, AlertTriangle, Maximize2, X, Search, Scan } from 'lucide-react';
import { useSchemaGraphData } from '../hooks/useSchemaGraphData';
import { splitColumnRef } from '../hooks/useVisualizeSchema';
import { useTheme } from '../context/ThemeContext';
import { Alert } from './ui/alert';

/** React Flow's <Background>/<MiniMap> paint their `color`/`nodeColor` props as
 * raw SVG presentation attributes, which don't parse `var(--token)` the way an
 * inline style would — so these need concrete colors, resolved from the active
 * theme's tokens (not a value hardcoded to one theme) and refreshed on switch. */
function useResolvedThemeColors(theme: string) {
  const [colors, setColors] = useState({ grid: '#1e293b', highlight: '#c8903f', dim: '#334155', mask: '#0b1119b3' });
  useEffect(() => {
    const styles = getComputedStyle(document.documentElement);
    const read = (name: string, fallback: string) => styles.getPropertyValue(name).trim() || fallback;
    const background = read('--background', '#0b1119');
    setColors({
      grid: read('--border', '#1e293b'),
      highlight: read('--primary', '#c8903f'),
      dim: read('--muted-foreground', '#334155'),
      // --background is always an opaque 6-digit hex (see index.css) — append an
      // alpha channel for the MiniMap's mask overlay rather than a fixed value.
      mask: /^#[0-9a-fA-F]{6}$/.test(background) ? `${background}b3` : 'rgba(11, 17, 25, 0.7)',
    });
    // theme drives which values are on :root at read time — re-run on switch.
  }, [theme]);
  return colors;
}

// ── Custom Table Node Component ───────────────────────────────────────────────
/** Below this zoom a table renders as just its name + column count: the column
 * list is unreadable there anyway, and hundreds of them make panning lag. */
const COMPACT_ZOOM = 0.45;
const zoomedOutSelector = (s: { transform: [number, number, number] }) => s.transform[2] < COMPACT_ZOOM;

const TableNode = ({ data, selected }: { data: any; selected: boolean }) => {
  const isHighlighted = data.isHighlighted;
  const zoomedOut = useStore(zoomedOutSelector);

  if (zoomedOut) {
    return (
      <div
        className={`w-64 rounded-xl border px-4 py-3 font-sans ${
          selected || isHighlighted ? 'border-primary ring-2 ring-primary/30' : 'border-border'
        } bg-popover`}
      >
        <Handle type="target" position={Position.Left} className="h-4 w-2 rounded-sm border-none bg-primary" />
        <p className="truncate font-display text-lg font-bold text-foreground">{data.label}</p>
        <p className="text-sm text-muted-foreground">{data.columns.length} columns</p>
        <Handle type="source" position={Position.Right} className="h-4 w-2 rounded-sm border-none bg-primary" />
      </div>
    );
  }

  return (
    <div
      className={`w-64 overflow-hidden rounded-xl border font-sans text-sm backdrop-blur-xl transition-all ${
        selected
          ? 'border-primary ring-2 ring-primary/30'
          : isHighlighted
          ? 'border-primary ring-2 ring-primary/20'
          : 'shadow-depth-2 border-border'
      } bg-popover/95`}
    >
      <Handle type="target" position={Position.Left} className="h-4 w-2 rounded-sm border-none bg-primary" />

      <div
        className={`flex items-center justify-between border-b px-4 py-2 ${
          isHighlighted ? 'border-primary/30 bg-primary/20' : 'border-border bg-foreground/[0.04]'
        }`}
      >
        <span className="font-display font-bold tracking-wide text-foreground">{data.label}</span>
      </div>

      <div className="max-h-48 space-y-1 overflow-y-auto custom-scrollbar p-2">
        {data.columns.map((col: any) => (
          <div key={col.name} className="flex items-center justify-between rounded px-2 py-1 text-xs hover:bg-foreground/5">
            <div className="flex items-center gap-1.5">
              <span className={col.primary_key ? 'font-bold text-warning-text' : 'text-foreground/85'}>{col.name}</span>
              {col.primary_key && <span className="text-[11px] text-warning-text/80">(PK)</span>}
              {col.foreign_key && <span className="text-[11px] text-violet-text/80">(FK)</span>}
            </div>
            <span className="font-mono text-[11px] text-muted-foreground/80">{col.data_type.split('(')[0]}</span>
          </div>
        ))}
      </div>

      <Handle type="source" position={Position.Right} className="h-4 w-2 rounded-sm border-none bg-primary" />
    </div>
  );
};

const nodeTypes = {
  tableNode: TableNode,
};

interface SchemaGraphProps {
  highlightedTables?: string[];
}

// ── Layout ───────────────────────────────────────────────────────────────────
// Tables linked by foreign keys are laid out together: each connected group is
// a compact block (BFS order from its most-connected table, so neighbours sit
// close), blocks are packed largest-first into rows of a roughly square
// canvas, and tables with no relations share one block at the end. A fixed
// 3-column grid turned large databases into a tall strip that fitView shrank
// to nothing.
const CELL_W = 330;
const CELL_H = 300;
const BLOCK_GAP = 140;
/** Above this many tables the graph opens on the largest group, not all of it. */
const LARGE_GRAPH = 60;
/** Above this many relations, edge labels are dropped (clutter + render cost). */
const EDGE_LABEL_LIMIT = 120;

interface Layout {
  newNodes: Node[];
  newEdges: Edge[];
  /** Node ids of the largest related group (initial view for big graphs). */
  focusIds: string[];
  neighbours: Map<string, Set<string>>;
}

export function buildNodesAndEdges(tables: any[], highlightedTables: string[]): Layout {
  const ids = new Set<string>(tables.map((t) => t.name));
  const neighbours = new Map<string, Set<string>>();
  tables.forEach((t) => neighbours.set(t.name, new Set()));

  type Rel = { source: string; target: string; column: string };
  const rels: Rel[] = [];
  tables.forEach((t) =>
    t.columns.forEach((col: any) => {
      if (!col.foreign_key) return;
      const [target] = splitColumnRef(col.foreign_key);
      if (!ids.has(target)) return; // target not synced / filtered out
      rels.push({ source: t.name, target, column: col.name });
      if (target !== t.name) {
        neighbours.get(t.name)!.add(target);
        neighbours.get(target)!.add(t.name);
      }
    }),
  );

  // Connected groups, each in BFS order from its most-connected table.
  const seen = new Set<string>();
  const groups: string[][] = [];
  const loners: string[] = [];
  const byDegree = [...ids].sort((a, b) => neighbours.get(b)!.size - neighbours.get(a)!.size || a.localeCompare(b));
  for (const start of byDegree) {
    if (seen.has(start)) continue;
    if (neighbours.get(start)!.size === 0) {
      seen.add(start);
      loners.push(start);
      continue;
    }
    const order: string[] = [];
    const queue = [start];
    seen.add(start);
    while (queue.length) {
      const id = queue.shift()!;
      order.push(id);
      [...neighbours.get(id)!]
        .sort((a, b) => neighbours.get(b)!.size - neighbours.get(a)!.size)
        .forEach((n) => {
          if (!seen.has(n)) {
            seen.add(n);
            queue.push(n);
          }
        });
    }
    groups.push(order);
  }
  groups.sort((a, b) => b.length - a.length);
  loners.sort((a, b) => a.localeCompare(b));
  if (loners.length) groups.push(loners);

  // Each group becomes a near-square block; blocks are shelf-packed into rows.
  // Several canvas widths are tried and the one whose overall shape is closest
  // to a landscape screen wins (a width guessed from the table count alone put
  // equal-sized groups one per row — a tall strip again).
  const blocks = groups.map((group) => {
    const cols = Math.max(1, Math.ceil(Math.sqrt(group.length * 1.6)));
    return { group, cols, w: cols * CELL_W, h: Math.ceil(group.length / cols) * CELL_H };
  });
  const pack = (canvasW: number) => {
    const origins: { x: number; y: number }[] = [];
    let x = 0;
    let y = 0;
    let rowH = 0;
    let maxX = 0;
    for (const b of blocks) {
      if (x > 0 && x + b.w > canvasW) {
        x = 0;
        y += rowH + BLOCK_GAP;
        rowH = 0;
      }
      origins.push({ x, y });
      maxX = Math.max(maxX, x + b.w);
      x += b.w + BLOCK_GAP;
      rowH = Math.max(rowH, b.h);
    }
    return { origins, width: maxX, height: y + rowH };
  };
  const widest = Math.max(CELL_W, ...blocks.map((b) => b.w));
  const total = blocks.reduce((sum, b) => sum + b.w + BLOCK_GAP, 0);
  let best = pack(widest);
  for (let step = 1; step <= 24; step++) {
    const candidate = pack(widest + ((total - widest) * step) / 24);
    const score = (r: { width: number; height: number }) => Math.abs(Math.log(r.width / Math.max(r.height, 1) / 1.6));
    if (score(candidate) < score(best)) best = candidate;
  }
  const positions = new Map<string, { x: number; y: number }>();
  blocks.forEach((b, bi) =>
    b.group.forEach((id, i) =>
      positions.set(id, {
        x: best.origins[bi].x + (i % b.cols) * CELL_W,
        y: best.origins[bi].y + Math.floor(i / b.cols) * CELL_H,
      }),
    ),
  );

  const newNodes: Node[] = tables.map((table) => ({
    id: table.name,
    type: 'tableNode',
    position: positions.get(table.name)!,
    // Size known up front (w-64; header + up to max-h-48 of column rows), so
    // fitView frames off-screen tables too — with onlyRenderVisibleElements
    // they are never rendered, hence never measured.
    initialWidth: 256,
    initialHeight: 57 + Math.min(table.columns.length * 28, 192),
    data: {
      label: table.name,
      columns: table.columns,
      isHighlighted: highlightedTables.includes(table.name),
    },
  }));

  const showLabels = rels.length <= EDGE_LABEL_LIMIT;
  const newEdges: Edge[] = rels.map(({ source, target, column }) => {
    const hot = highlightedTables.includes(source) || highlightedTables.includes(target);
    return {
      id: `e-${source}-${target}-${column}`,
      source,
      target,
      label: showLabels ? column : undefined,
      animated: hot,
      style: {
        // Edge `style` is applied as an inline style on the SVG path, so
        // CSS design tokens resolve here (primary = highlighted, violet = default).
        stroke: hot ? 'var(--primary)' : 'var(--violet-text)',
        strokeWidth: 2,
      },
      markerEnd: {
        type: MarkerType.ArrowClosed,
        // React Flow renders the marker arrow with inline style, so var() works.
        color: hot ? 'var(--primary)' : 'var(--violet-text)',
      },
    };
  });

  const focusIds = groups[0] && groups[0] !== loners ? groups[0].slice(0, 40) : [...ids].slice(0, 30);
  return { newNodes, newEdges, focusIds, neighbours };
}

export default function SchemaGraph({ highlightedTables = [] }: SchemaGraphProps) {
  const { schema, loading, error, staleWarning, refetch } = useSchemaGraphData();
  const { theme } = useTheme();
  const themeColors = useResolvedThemeColors(theme);
  const [nodes, setNodes, onNodesChange] = useNodesState<Node>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [schemaFilter, setSchemaFilter] = useState<string>('all');
  const [search, setSearch] = useState('');
  const flowRef = useRef<ReactFlowInstance | null>(null);
  const layoutRef = useRef<Layout | null>(null);

  const schemaNames = useMemo(
    () => [...new Set<string>((schema?.tables ?? []).map((t: any) => t.schema_name || 'public'))].sort(),
    [schema],
  );
  useEffect(() => {
    if (schemaFilter !== 'all' && !schemaNames.includes(schemaFilter)) setSchemaFilter('all');
  }, [schemaNames, schemaFilter]);

  const visibleTables = useMemo(
    () =>
      (schema?.tables ?? []).filter(
        (t: any) => schemaFilter === 'all' || (t.schema_name || 'public') === schemaFilter,
      ),
    [schema, schemaFilter],
  );

  /** Large graphs open on their main related group at a readable zoom; small ones fit entirely. */
  const fitInitial = (instance: ReactFlowInstance | null = flowRef.current) => {
    const layout = layoutRef.current;
    if (!instance || !layout) return;
    const big = layout.newNodes.length > LARGE_GRAPH;
    void instance.fitView({
      nodes: big ? layout.focusIds.map((id) => ({ id })) : undefined,
      padding: 0.15,
      maxZoom: 1,
      duration: 0,
    });
  };

  const fitAll = () => void flowRef.current?.fitView({ padding: 0.05, duration: 300 });

  /** Zoom to a table and the tables it links to, and select it. */
  const focusTable = (id: string) => {
    const instance = flowRef.current;
    const related = layoutRef.current?.neighbours.get(id) ?? new Set<string>();
    setNodes((nds) => nds.map((n) => ({ ...n, selected: n.id === id })));
    void instance?.fitView({
      nodes: [id, ...related].slice(0, 25).map((n) => ({ id: n })),
      padding: 0.25,
      maxZoom: 1,
      duration: 400,
    });
    setSearch('');
  };

  const matches = useMemo((): string[] => {
    const q = search.trim().toLowerCase();
    if (!q) return [];
    return visibleTables
      .map((t: any) => t.name as string)
      .filter((n: string) => n.toLowerCase().includes(q))
      .slice(0, 8);
  }, [search, visibleTables]);

  // Close fullscreen on Escape key
  useEffect(() => {
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsFullscreen(false);
    };
    if (isFullscreen) {
      document.addEventListener('keydown', handleEsc);
      document.body.style.overflow = 'hidden';
    }
    return () => {
      document.removeEventListener('keydown', handleEsc);
      document.body.style.overflow = '';
    };
  }, [isFullscreen]);

  // Full layout rebuild whenever the schema or the schema filter changes —
  // uses whichever `highlightedTables` is current — then re-frame the view.
  useEffect(() => {
    if (!schema?.tables) return;
    const layout = buildNodesAndEdges(visibleTables, highlightedTables);
    layoutRef.current = layout;
    setNodes(layout.newNodes);
    setEdges(layout.newEdges);
    const raf = requestAnimationFrame(() => fitInitial());
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- highlight-only
    // changes are handled by the effect below without a full rebuild.
  }, [visibleTables]);

  // Update highlighted state without full refetch if nodes exist
  useEffect(() => {
    if (nodes.length > 0) {
      setNodes((nds) =>
        nds.map((node) => ({
          ...node,
          data: {
            ...node.data,
            isHighlighted: highlightedTables.includes(node.id),
          },
        })),
      );

      setEdges((eds) =>
        eds.map((edge): Edge => {
          const isHighlight = highlightedTables.includes(edge.source) || highlightedTables.includes(edge.target);
          return {
            ...edge,
            animated: isHighlight,
            style: {
              ...edge.style,
              stroke: isHighlight ? 'var(--primary)' : 'var(--violet-text)',
            },
            markerEnd: {
              ...(edge.markerEnd as Record<string, unknown>),
              color: isHighlight ? 'var(--primary)' : 'var(--violet-text)',
            } as Edge['markerEnd'],
          };
        }),
      );
    }
  }, [highlightedTables]);

  if (loading && nodes.length === 0) {
    return (
      <div className="flex h-full w-full flex-col items-center justify-center rounded-xl border border-border bg-background text-muted-foreground">
        <Loader2 className="mb-4 h-8 w-8 animate-spin text-violet-text" />
        <p>Loading schema visualization…</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex h-full w-full flex-col items-center justify-center rounded-xl border border-destructive-border bg-background text-destructive-text">
        <p className="mb-4">{error}</p>
        <button onClick={() => refetch()} className="rounded-lg bg-destructive-bg px-4 py-2 transition-colors hover:bg-destructive-text/20">
          Try Again
        </button>
      </div>
    );
  }

  // ── Shared graph content renderer ──────────────────────────────────────────
  const renderGraphContent = (fullscreen: boolean) => (
    <>
      {/* Stale data warning banner */}
      {staleWarning && (
        <Alert
          variant="warning"
          icon={AlertTriangle}
          className="absolute bottom-4 left-4 right-56 z-10 items-center py-2 backdrop-blur"
        >
          <div className="flex items-center gap-2">
            <span className="flex-1 text-xs">{staleWarning}</span>
            <button
              onClick={() => refetch()}
              className="shrink-0 rounded bg-warning-text/10 px-2 py-1 text-[11px] font-medium text-warning-text transition-colors hover:bg-warning-text/20"
            >
              Retry
            </button>
          </div>
        </Alert>
      )}

      <div className={`absolute z-10 flex flex-wrap items-start gap-2 ${fullscreen ? 'left-4 top-16' : 'left-4 top-4'}`}>
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && matches[0]) focusTable(matches[0]);
              if (e.key === 'Escape') setSearch('');
            }}
            placeholder={`Find a table (${visibleTables.length})`}
            aria-label="Find a table in the graph"
            className="h-8 w-56 rounded-lg border border-border bg-card/90 pl-8 pr-2 text-xs text-foreground backdrop-blur placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
          />
          {matches.length > 0 && (
            <ul className="absolute left-0 top-9 w-72 overflow-hidden rounded-lg border border-border bg-popover shadow-[var(--shadow-sm)]">
              {matches.map((name: string) => (
                <li key={name}>
                  <button
                    type="button"
                    onClick={() => focusTable(name)}
                    className="w-full truncate px-3 py-1.5 text-left font-mono text-xs text-foreground hover:bg-accent"
                  >
                    {name}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        {schemaNames.length > 1 && (
          <select
            value={schemaFilter}
            onChange={(e) => setSchemaFilter(e.target.value)}
            aria-label="Show tables from schema"
            className="h-8 rounded-lg border border-border bg-card/90 px-2 text-xs text-foreground backdrop-blur focus:outline-none focus:ring-2 focus:ring-ring"
          >
            <option value="all">All schemas ({schema?.tables?.length ?? 0})</option>
            {schemaNames.map((n) => (
              <option key={n} value={n}>
                {n} ({(schema?.tables ?? []).filter((t: any) => (t.schema_name || 'public') === n).length})
              </option>
            ))}
          </select>
        )}
      </div>

      <div className="absolute right-4 top-4 z-10 flex gap-2">
        <button
          onClick={fitAll}
          className="rounded-lg border border-border bg-card/80 p-2 text-foreground/85 backdrop-blur transition-colors hover:bg-foreground/10"
          title="Fit all tables"
          aria-label="Fit all tables"
        >
          <Scan className="h-4 w-4" />
        </button>
        <button
          onClick={() => refetch()}
          className="rounded-lg border border-border bg-card/80 p-2 text-foreground/85 backdrop-blur transition-colors hover:bg-foreground/10"
          title="Refresh schema graph"
        >
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
        </button>
        {fullscreen ? (
          <button
            onClick={() => setIsFullscreen(false)}
            className="rounded-lg border border-border bg-card/80 p-2 text-foreground/85 backdrop-blur transition-colors hover:bg-destructive-bg hover:text-destructive-text"
            title="Close fullscreen"
          >
            <X className="h-4 w-4" />
          </button>
        ) : (
          <button
            onClick={() => setIsFullscreen(true)}
            className="rounded-lg border border-border bg-card/80 p-2 text-foreground/85 backdrop-blur transition-colors hover:bg-violet-bg hover:text-violet-text"
            title="Expand to fullscreen"
          >
            <Maximize2 className="h-4 w-4" />
          </button>
        )}
      </div>

      <ReactFlow
        key={fullscreen ? 'fs' : 'inline'}
        nodes={nodes}
        edges={edges}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        nodeTypes={nodeTypes}
        onInit={(instance) => {
          flowRef.current = instance;
          fitInitial(instance);
        }}
        className="bg-background"
        defaultEdgeOptions={{ type: 'smoothstep' }}
        minZoom={0.02}
        maxZoom={2}
        onlyRenderVisibleElements
      >
        {/* Background/MiniMap colors are written to SVG presentation attributes
            (fill/color), where CSS var() does NOT resolve — so they're resolved
            to concrete strings from the active theme's tokens instead (see
            useResolvedThemeColors above), rather than hardcoded to one theme. */}
        <Background color={themeColors.grid} gap={24} size={2} />
        <Controls className="border-border bg-card fill-foreground" />
        <MiniMap
          nodeColor={(n) => (n.data?.isHighlighted ? themeColors.highlight : themeColors.dim)}
          maskColor={themeColors.mask}
          className="border border-border bg-card"
        />
      </ReactFlow>
    </>
  );

  // ── Fullscreen overlay ────────────────────────────────────────────────────
  if (isFullscreen) {
    return (
      <>
        {/* Keep inline placeholder so layout doesn't collapse */}
        <div className="relative h-full w-full overflow-hidden rounded-xl border border-border bg-background">
          <div className="flex h-full w-full flex-col items-center justify-center text-muted-foreground">
            <Maximize2 className="mb-2 h-6 w-6 text-violet-text" />
            <p className="text-sm">Graph is in fullscreen mode</p>
            <button
              onClick={() => setIsFullscreen(false)}
              className="mt-3 rounded-lg border border-border px-3 py-1.5 text-xs text-foreground/85 transition-colors hover:bg-foreground/[0.06]"
            >
              Exit Fullscreen
            </button>
          </div>
        </div>

        {/* Fullscreen overlay — fixed, covers entire viewport */}
        {createPortal(
          <div className="fixed inset-0 z-50 flex flex-col">
            {/* Backdrop */}
            <div
              className="absolute inset-0 bg-background/80 backdrop-blur-sm"
              onClick={() => setIsFullscreen(false)}
              aria-hidden="true"
            />
            {/* Graph container */}
            <div className="relative z-10 m-4 flex-1 overflow-hidden rounded-2xl border border-border bg-background shadow-[0_0_60px_color-mix(in_srgb,var(--chart-4)_15%,transparent)]">
              {/* Title bar */}
              <div className="absolute left-4 top-4 z-10">
                <h3 className="font-display text-sm font-semibold tracking-wide text-foreground/90">
                  Schema Graph
                  <span className="ml-2 text-xs font-normal text-muted-foreground">
                    {nodes.length} table{nodes.length !== 1 ? 's' : ''} · {edges.length} relation{edges.length !== 1 ? 's' : ''}
                  </span>
                </h3>
                <p className="mt-0.5 text-[11px] text-muted-foreground">Press Esc or click outside to close</p>
              </div>
              {renderGraphContent(true)}
            </div>
          </div>,
          document.body
        )}
      </>
    );
  }

  return (
    <div className="relative h-full w-full overflow-hidden rounded-xl border border-border bg-background">
      {renderGraphContent(false)}
    </div>
  );
}
