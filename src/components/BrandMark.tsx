import { cn } from '@/lib/utils';

interface BrandMarkProps {
  className?: string;
}

/**
 * Vectrix mark — a "V" drawn as two query paths converging on one result.
 * Solid accent tile, no gradient or glow, so it reads cleanly at 20–32px.
 */
const BrandMark = ({ className }: BrandMarkProps) => (
  <svg viewBox="0 0 32 32" aria-hidden="true" className={cn('h-8 w-8 shrink-0', className)}>
    <rect width="32" height="32" rx="8" fill="var(--primary)" />
    <path
      d="M9.5 10.5 16 22l6.5-11.5"
      fill="none"
      stroke="var(--primary-foreground)"
      strokeWidth="2.6"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <circle cx="16" cy="22" r="1.9" fill="var(--primary-foreground)" />
  </svg>
);

export default BrandMark;
