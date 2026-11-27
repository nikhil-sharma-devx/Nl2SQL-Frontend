/**
 * ProductPreview — the right-hand panel of the sign-in screen.
 *
 * Walks one sample question through the real pipeline (schema grounding →
 * SQL generation → validation → result) so a first-time visitor understands
 * what Vectrix does before they have an account. All data here is synthetic
 * and labelled as such.
 */
import { Check, CornerDownRight, MessageSquareText } from 'lucide-react';
import type { CSSProperties, ReactNode } from 'react';

const SAMPLE_QUESTION = 'Top customers by revenue this year, with their region';

const SAMPLE_SQL = `SELECT c.name, r.name AS region,
       SUM(o.total_amount) AS revenue
FROM orders o
JOIN customers c ON c.id = o.customer_id
JOIN regions r   ON r.id = c.region_id
WHERE o.created_at >= date_trunc('year', now())
GROUP BY c.name, r.name
ORDER BY revenue DESC
LIMIT 5;`;

const SAMPLE_ROWS: Array<[string, string, string]> = [
  ['Northwind Traders', 'EMEA', '1,284,920'],
  ['Halvorsen & Co.', 'Nordics', '1,102,416'],
  ['Pacific Rim Supply', 'APAC', '986,300'],
];

const KEYWORDS = /\b(SELECT|FROM|JOIN|ON|WHERE|GROUP BY|ORDER BY|LIMIT|AS|DESC|AND)\b/;
const FUNCTIONS = /\b(SUM|date_trunc|now)\b/;
const TOKEN = /(\b(?:SELECT|FROM|JOIN|ON|WHERE|GROUP BY|ORDER BY|LIMIT|AS|DESC|AND|SUM|date_trunc|now)\b|'[^']*'|\b\d+\b)/g;

/** Minimal highlighter for the fixed sample — keywords, functions, strings, numbers. */
function highlight(sql: string): ReactNode[] {
  return sql.split(TOKEN).map((part, i) => {
    if (!part) return null;
    if (KEYWORDS.test(part) && part.toUpperCase() === part) {
      return <span key={i} className="text-primary">{part}</span>;
    }
    if (FUNCTIONS.test(part)) return <span key={i} className="text-[var(--chart-4)]">{part}</span>;
    if (part.startsWith("'")) return <span key={i} className="text-[var(--chart-2)]">{part}</span>;
    if (/^\d+$/.test(part)) return <span key={i} className="text-[var(--chart-3)]">{part}</span>;
    return part;
  });
}

/** Staggered entrance for the pipeline steps; disabled by the global reduced-motion rule. */
const step = (i: number): CSSProperties => ({
  animation: `pipelineIn 0.45s cubic-bezier(0.16, 1, 0.3, 1) ${0.15 + i * 0.14}s both`,
});

const StepLabel = ({ n, children }: { n: number; children: ReactNode }) => (
  <p className="mb-2 flex items-center gap-2 text-xs font-medium text-muted-foreground">
    <span className="flex h-4 w-4 items-center justify-center rounded-full border border-border text-[11px] tabular-nums text-muted-foreground">
      {n}
    </span>
    {children}
  </p>
);

const TableChip = ({ name, note }: { name: string; note?: string }) => (
  <span className="inline-flex items-center gap-1.5 rounded-md border border-border bg-card px-2 py-1 font-mono text-xs text-foreground">
    <svg viewBox="0 0 16 16" className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true">
      <rect x="1.5" y="2.5" width="13" height="11" rx="1.5" fill="none" stroke="currentColor" strokeWidth="1.2" />
      <path d="M1.5 6h13M6 6v7.5" stroke="currentColor" strokeWidth="1.2" />
    </svg>
    {name}
    {note && <span className="font-sans text-[11px] text-muted-foreground">{note}</span>}
  </span>
);

const capabilities = [
  {
    title: 'Grounded in your schema',
    body: 'Only the tables a question needs, joined along your real foreign keys.',
  },
  {
    title: 'Checked before it runs',
    body: 'Syntax and columns are verified, and failed checks are corrected automatically.',
  },
  {
    title: 'Nothing hidden',
    body: 'See the exact tables and SQL behind every answer.',
  },
];

const ProductPreview = () => (
  <div className="mx-auto flex w-full max-w-[560px] flex-col">
    <h2 className="text-[26px] font-semibold leading-[1.15] tracking-[-0.02em] text-foreground text-balance">
      Ask your database a question in plain English.
    </h2>
    <p className="mt-2.5 max-w-[50ch] text-[15px] leading-relaxed text-muted-foreground">
      Vectrix finds the right tables, writes the SQL, and checks it against your real schema before
      anything runs. It works with PostgreSQL and MySQL.
    </p>

    <figure
      className="mt-6 overflow-hidden rounded-xl border border-border bg-card shadow-[var(--shadow-md)]"
      aria-label="Example: how Vectrix answers a question"
    >
      <div className="flex items-center gap-2.5 border-b border-border px-4 py-3" style={step(0)}>
        <MessageSquareText className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        <p className="min-w-0 flex-1 truncate text-sm text-foreground">{SAMPLE_QUESTION}</p>
        <span className="shrink-0 rounded-md bg-muted px-1.5 py-0.5 text-[11px] text-muted-foreground">
          Sample
        </span>
      </div>

      <div className="space-y-3.5 p-4">
        <div style={step(1)}>
          <StepLabel n={1}>Tables found in your schema</StepLabel>
          <div className="flex flex-wrap items-center gap-1.5">
            <TableChip name="orders" />
            <TableChip name="customers" />
            <span className="inline-flex items-center gap-1 text-muted-foreground">
              <CornerDownRight className="h-3.5 w-3.5" aria-hidden="true" />
            </span>
            <TableChip name="regions" note="via customers.region_id" />
          </div>
        </div>

        <div style={step(2)}>
          <StepLabel n={2}>Generated SQL</StepLabel>
          <pre className="overflow-x-auto rounded-lg bg-muted px-3.5 py-3 font-mono text-[12px] leading-[1.55] text-foreground custom-scrollbar">
            <code>{highlight(SAMPLE_SQL)}</code>
          </pre>
        </div>

        <div style={step(3)}>
          <StepLabel n={3}>Validation</StepLabel>
          <ul className="flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-foreground">
            {['Syntax parsed', '8 columns exist', 'Joins match foreign keys'].map((c) => (
              <li key={c} className="flex items-center gap-1.5">
                <Check className="h-3.5 w-3.5 text-success-text" strokeWidth={2.5} aria-hidden="true" />
                {c}
              </li>
            ))}
          </ul>
        </div>

        <div style={step(4)}>
          <StepLabel n={4}>Result</StepLabel>
          <div className="overflow-hidden rounded-lg border border-border">
            <table className="w-full text-left text-xs">
              <thead className="bg-muted text-muted-foreground">
                <tr>
                  <th className="px-3 py-1.5 font-medium">name</th>
                  <th className="px-3 py-1.5 font-medium">region</th>
                  <th className="px-3 py-1.5 text-right font-medium">revenue</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {SAMPLE_ROWS.map(([name, region, revenue]) => (
                  <tr key={name}>
                    <td className="px-3 py-1.5 text-foreground">{name}</td>
                    <td className="px-3 py-1.5 text-muted-foreground">{region}</td>
                    <td className="px-3 py-1.5 text-right font-mono text-foreground">{revenue}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </figure>

    <dl className="mt-6 grid gap-x-6 gap-y-4 border-t border-border pt-5 sm:grid-cols-3">
      {capabilities.map((c) => (
        <div key={c.title}>
          <dt className="text-[13px] font-semibold text-foreground">{c.title}</dt>
          <dd className="mt-1 text-[13px] leading-relaxed text-muted-foreground">{c.body}</dd>
        </div>
      ))}
    </dl>
  </div>
);

export default ProductPreview;
