import { describe, expect, it, vi } from 'vitest';

vi.mock('../context/ConnectionContext', () => ({ useConnections: () => ({ activeConnectionId: null }) }));
vi.mock('../api/client', () => ({ getVisualizeSchema: vi.fn() }));

import { splitColumnRef } from './useVisualizeSchema';

describe('splitColumnRef', () => {
  it('splits a public foreign key', () => {
    expect(splitColumnRef('users.id')).toEqual(['users', 'id']);
  });
  it('keeps the schema on the table for other schemas', () => {
    expect(splitColumnRef('sales.orders.id')).toEqual(['sales.orders', 'id']);
  });
  it('handles a bare name', () => {
    expect(splitColumnRef('orders')).toEqual(['orders', '']);
  });
});
