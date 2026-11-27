import { describe, it, expect } from 'vitest';
import { getSuggestions, type SchemaMetadata } from './autocomplete';

const schema: SchemaMetadata = {
  tables: [
    {
      name: 'orders',
      columns: [
        { name: 'id', data_type: 'INTEGER', primary_key: true },
        { name: 'total', data_type: 'NUMERIC(10,2)' },
        { name: 'status', data_type: 'VARCHAR' },
        { name: 'created_at', data_type: 'TIMESTAMP' },
      ],
    },
    {
      name: 'customers',
      columns: [
        { name: 'name', data_type: 'TEXT' },
        { name: 'balance', data_type: 'MONEY' },
      ],
    },
  ],
};

describe('getSuggestions', () => {
  it('returns nothing without a schema or with input shorter than 2 chars', () => {
    expect(getSuggestions('orders', null)).toEqual([]);
    expect(getSuggestions('orders', { tables: [] })).toEqual([]);
    expect(getSuggestions('o', schema)).toEqual([]);
    expect(getSuggestions('   ', schema)).toEqual([]);
  });

  it('suggests table-based questions when the input mentions a table', () => {
    const s = getSuggestions('orders', schema);
    expect(s).toContain('How many orders are there?');
    expect(s).toContain('Show all records from orders');
    expect(s.length).toBeLessThanOrEqual(5);
    // Every suggestion must contain what the user typed.
    for (const x of s) expect(x.toLowerCase()).toContain('orders');
  });

  it('is case-insensitive and ignores surrounding whitespace', () => {
    expect(getSuggestions('  ORDERS ', schema)).toEqual(getSuggestions('orders', schema));
  });

  it('matches partial table names', () => {
    expect(getSuggestions('cust', schema)).toContain('Show all records from customers');
  });

  it('offers count suggestions for "how many" style input', () => {
    expect(getSuggestions('how many', schema)).toEqual([
      'How many orders are there?',
      'How many customers are there?',
    ]);
  });

  it('offers averages over numeric columns (MONEY is excluded from the "avg" verb path)', () => {
    expect(getSuggestions('what is the average', schema)).toEqual([]);
    const s = getSuggestions('average', schema);
    // id + total are numeric for orders; customers.balance is MONEY which this path skips.
    expect(s).toEqual(['What is the average id of orders?', 'What is the average total of orders?']);
  });

  it('never returns an exact echo of the input and dedupes', () => {
    const s = getSuggestions('how many orders are there?', schema);
    expect(s).not.toContain('How many orders are there?');
    expect(new Set(s).size).toBe(s.length);
  });

  it('caps results at 5', () => {
    const wide: SchemaMetadata = {
      tables: Array.from({ length: 10 }, (_, i) => ({ name: `t${i}`, columns: [] })),
    };
    expect(getSuggestions('show', wide)).toHaveLength(5);
  });
});
