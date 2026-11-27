import { describe, it, expect, afterEach } from 'vitest';
import ProductPreview from './ProductPreview';
import { render, cleanup, getByText } from '../../test/dom';

afterEach(() => cleanup());

describe('ProductPreview', () => {
  it('shows the sample question, labelled as a sample', () => {
    const { container } = render(<ProductPreview />);
    expect(getByText(container, 'Top customers by revenue this year, with their region')).toBeInTheDocument();
    expect(getByText(container, 'Sample')).toBeInTheDocument();
  });

  it('walks through the pipeline steps', () => {
    const { container } = render(<ProductPreview />);
    const figure = container.querySelector('figure')!;
    // Steps appear in pipeline order (each label is prefixed by its step number).
    const text = figure.textContent ?? '';
    const order = ['1Tables found in your schema', '2Generated SQL', '3Validation', '4Result'].map((l) =>
      text.indexOf(l),
    );
    expect(order.every((i) => i >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    // Referenced tables are surfaced as chips.
    for (const table of ['orders', 'customers', 'regions']) {
      expect(text).toContain(table);
    }
    // The generated SQL is rendered verbatim (highlighting must not drop text).
    expect(container.querySelector('pre code')?.textContent).toContain('SUM(o.total_amount) AS revenue');
  });

  it('renders the result table with one row per sample customer', () => {
    const { container } = render(<ProductPreview />);
    const headers = Array.from(container.querySelectorAll('thead th')).map((th) => th.textContent);
    expect(headers).toEqual(['name', 'region', 'revenue']);
    const rows = Array.from(container.querySelectorAll('tbody tr')).map((tr) =>
      Array.from(tr.querySelectorAll('td')).map((td) => td.textContent),
    );
    expect(rows).toEqual([
      ['Northwind Traders', 'EMEA', '1,284,920'],
      ['Halvorsen & Co.', 'Nordics', '1,102,416'],
      ['Pacific Rim Supply', 'APAC', '986,300'],
    ]);
  });
});
