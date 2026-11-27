import { describe, it, expect } from 'vitest';
import { cn } from './utils';

describe('cn', () => {
  it('joins truthy class values and drops falsy ones', () => {
    expect(cn('a', false, null, undefined, 0, '', 'b')).toBe('a b');
  });

  it('flattens arrays and conditional objects', () => {
    expect(cn(['a', ['b']], { c: true, d: false })).toBe('a b c');
  });

  it('does NOT resolve conflicting Tailwind utilities (clsx only, no tailwind-merge)', () => {
    // Documents current behaviour: later classes do not override earlier ones,
    // so callers must avoid passing conflicting utilities via className.
    expect(cn('px-2', 'px-4')).toBe('px-2 px-4');
  });
});
