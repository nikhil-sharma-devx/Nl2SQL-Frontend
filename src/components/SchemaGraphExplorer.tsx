import { lazy } from 'react';
import Canvas3DGuard from '@/3d/Canvas3DGuard';
import SchemaGraph from './SchemaGraph';
import { useVisualizeSchema } from '@/hooks/useVisualizeSchema';

/** Above this many tables the 3D sphere is unreadable (and every table is an
 * animated DOM card), so the 2D graph — grouped layout, deep zoom, search
 * that zooms to the table, schema filter — is used instead. */
const MAX_3D_TABLES = 60;

// The R3F 3D graph (three/@react-three/fiber/drei) is heavy — keep it out of
// this chunk and only fetch it if Canvas3DGuard decides to render it at all.
const SchemaGraph3D = lazy(() => import('@/3d/SchemaGraph3D'));

interface SchemaGraphExplorerProps {
  highlightedTables?: string[];
}

/**
 * Public entry point for the schema explorer: renders the 3D interactive
 * graph on capable desktop browsers, falling back to the existing 2D
 * (@xyflow/react) graph on reduced-motion/touch/low-power/no-WebGL devices.
 * Both renderers share the same data via `useSchemaGraphData`. Large schemas
 * (> MAX_3D_TABLES) always get the 2D graph.
 */
export default function SchemaGraphExplorer({ highlightedTables = [] }: SchemaGraphExplorerProps) {
  const tableCount = useVisualizeSchema().data?.tables?.length ?? 0;
  if (tableCount > MAX_3D_TABLES) return <SchemaGraph highlightedTables={highlightedTables} />;
  return (
    <Canvas3DGuard fallback={<SchemaGraph highlightedTables={highlightedTables} />}>
      <SchemaGraph3D highlightedTables={highlightedTables} />
    </Canvas3DGuard>
  );
}
