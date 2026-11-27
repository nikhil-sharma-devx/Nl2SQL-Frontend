import { describe, it, expect } from 'vitest';
import { cva } from './cva';

const button = cva('base', {
  variants: {
    intent: { primary: 'bg-primary', danger: 'bg-red' },
    size: { sm: 'h-8', lg: 'h-10' },
  },
  defaultVariants: { intent: 'primary', size: 'sm' },
  compoundVariants: [{ intent: 'danger', size: 'lg', class: 'font-bold' }],
});

describe('cva', () => {
  it('applies default variants when no props are given', () => {
    expect(button()).toBe('base bg-primary h-8');
  });

  it('lets explicit props override defaults', () => {
    expect(button({ intent: 'danger' })).toBe('base bg-red h-8');
  });

  it('applies compound variants only when every condition matches', () => {
    expect(button({ intent: 'danger', size: 'lg' })).toBe('base bg-red h-10 font-bold');
    expect(button({ intent: 'primary', size: 'lg' })).toBe('base bg-primary h-10');
  });

  it('matches compound variants against defaults too', () => {
    const b = cva('x', {
      variants: { tone: { a: 'ta', b: 'tb' } },
      defaultVariants: { tone: 'b' },
      compoundVariants: [{ tone: 'b', className: 'cb' }],
    });
    expect(b()).toBe('x tb cb');
  });

  it('appends class then className after variant classes', () => {
    expect(button({ class: 'c1', className: 'c2' })).toBe('base bg-primary h-8 c1 c2');
  });

  it('falls back to the default when a variant prop is null', () => {
    // NOTE: upstream class-variance-authority treats an explicit `null` as
    // "no variant" (dropping the default); this shim uses `??`, so null
    // resolves to the default. Pinned here so a change is deliberate.
    expect(button({ size: null })).toBe('base bg-primary h-8');
  });

  it('works without a variants config', () => {
    expect(cva('only')({ className: 'extra' })).toBe('only extra');
  });
});
