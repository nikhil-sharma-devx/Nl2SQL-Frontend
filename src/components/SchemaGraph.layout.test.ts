import { describe, expect, it, vi } from 'vitest';

vi.mock('../hooks/useSchemaGraphData', () => ({ useSchemaGraphData: vi.fn() }));
vi.mock('../context/ThemeContext', () => ({ useTheme: () => ({ theme: 'light' }) }));

import { buildNodesAndEdges } from './SchemaGraph';

const col = (name: string, fk?: string) => ({ name, data_type: 'INTEGER', foreign_key: fk ?? null });

/** 3 schemas × 80 related tables (FK chains) + 60 unrelated tables = 300. */
function bigSchema() {
  const tables: any[] = [];
  for (const schema of ['sales', 'hr', 'ops']) {
    for (let i = 0; i < 80; i++) {
      const name = `${schema}.t${i}`;
      tables.push({
        name,
        schema_name: schema,
        columns: [col('id'), ...(i > 0 ? [col('parent_id', `${schema}.t${Math.floor((i - 1) / 2)}.id`)] : [])],
      });
    }
  }
  for (let i = 0; i < 60; i++) tables.push({ name: `lone${i}`, schema_name: 'public', columns: [col('id')] });
  return tables;
}

describe('schema graph layout', () => {
  it('lays a large database out roughly square, not as a tall strip', () => {
    const { newNodes } = buildNodesAndEdges(bigSchema(), []);
    const xs = newNodes.map((n) => n.position.x);
    const ys = newNodes.map((n) => n.position.y);
    const w = Math.max(...xs) - Math.min(...xs);
    const h = Math.max(...ys) - Math.min(...ys);
    expect(newNodes).toHaveLength(300);
    expect(h / w).toBeLessThan(1.2); // landscape-ish; the old 3-column grid was ~30:1
  });

  it('never stacks two tables on the same spot', () => {
    const { newNodes } = buildNodesAndEdges(bigSchema(), []);
    const spots = new Set(newNodes.map((n) => `${n.position.x},${n.position.y}`));
    expect(spots.size).toBe(newNodes.length);
  });

  it('keeps each related group in its own area and opens on the main group', () => {
    const { newNodes, focusIds } = buildNodesAndEdges(bigSchema(), []);
    const box = (prefix: string) => {
      const ps = newNodes.filter((n) => n.id.startsWith(`${prefix}.`)).map((n) => n.position);
      return {
        x0: Math.min(...ps.map((p) => p.x)),
        x1: Math.max(...ps.map((p) => p.x)) + 256,
        y0: Math.min(...ps.map((p) => p.y)),
        y1: Math.max(...ps.map((p) => p.y)) + 250,
      };
    };
    const boxes = ['sales', 'hr', 'ops'].map(box);
    for (let i = 0; i < boxes.length; i++)
      for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i];
        const b = boxes[j];
        const overlap = a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
        expect(overlap).toBe(false);
      }
    expect(focusIds.length).toBeGreaterThan(0);
    expect(new Set(focusIds.map((id) => id.split('.')[0])).size).toBe(1); // one related group
  });

  it('links schema-qualified foreign keys and drops links to missing tables', () => {
    const { newEdges, neighbours } = buildNodesAndEdges(
      [
        { name: 'sales.orders', schema_name: 'sales', columns: [col('id'), col('user_id', 'users.id'), col('x', 'gone.t.id')] },
        { name: 'users', schema_name: 'public', columns: [col('id')] },
      ],
      [],
    );
    expect(newEdges.map((e) => [e.source, e.target])).toEqual([['sales.orders', 'users']]);
    expect([...neighbours.get('users')!]).toEqual(['sales.orders']);
  });

  it('hides edge labels on large graphs', () => {
    const { newEdges } = buildNodesAndEdges(bigSchema(), []);
    expect(newEdges.length).toBeGreaterThan(120);
    expect(newEdges.every((e) => e.label === undefined)).toBe(true);
  });
});
