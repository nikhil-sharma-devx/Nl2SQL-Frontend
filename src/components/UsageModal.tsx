import { useState, useEffect, useRef } from 'react';
import { X, Zap, Activity, TrendingUp, DollarSign } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { getUsage } from '../api/client';
import { cn } from '@/lib/utils';
import { useFocusTrap } from '@/components/ui/dialog';

interface Props {
  open: boolean;
  onClose: () => void;
}

type Period = 'today' | '7d' | '30d';

const PERIODS: { id: Period; label: string }[] = [
  { id: 'today', label: 'Today' },
  { id: '7d', label: '7 days' },
  { id: '30d', label: '30 days' },
];

function fmt(n: number) {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(n);
}

export default function UsageModal({ open, onClose }: Props) {
  const [period, setPeriod] = useState<Period>('7d');
  const overlayRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  useFocusTrap(open, contentRef);

  useEffect(() => {
    if (!open) return;
    const handler = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [open, onClose]);

  const { data, isLoading, isError } = useQuery({
    queryKey: ['usage', period],
    queryFn: () => getUsage(period),
    enabled: open,
    staleTime: 60_000,
  });

  if (!open) return null;

  // Daily AI-query allowance (resets at midnight UTC); absent = unlimited.
  const dailyLimit: number | null | undefined = data?.daily_limit;
  const usedToday: number = data?.queries_today ?? 0;

  const stats = [
    {
      label: 'Queries run',
      value: data ? fmt(data.queries_used) : '—',
      icon: Activity,
      color: 'text-primary',
      bg: 'bg-primary/10',
    },
    {
      label: 'Tokens in',
      value: data ? fmt(data.tokens_in) : '—',
      icon: TrendingUp,
      color: 'text-info-text',
      bg: 'bg-info-bg',
    },
    {
      label: 'Tokens out',
      value: data ? fmt(data.tokens_out) : '—',
      icon: Zap,
      color: 'text-violet-text',
      bg: 'bg-violet-bg',
    },
    {
      label: 'Est. cost',
      value: data ? `$${data.est_cost_usd.toFixed(4)}` : '—',
      icon: DollarSign,
      color: 'text-warning-text',
      bg: 'bg-warning-bg',
    },
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      {/* Decorative click-to-dismiss layer, kept separate from the dialog below
          so aria-hidden here never shadows the actual dialog content from AT. */}
      <div
        ref={overlayRef}
        className="absolute inset-0 bg-black/60 backdrop-blur-sm"
        onClick={(e) => { if (e.target === overlayRef.current) onClose(); }}
        aria-hidden="true"
      />
      <div
        ref={contentRef}
        role="dialog"
        aria-modal="true"
        aria-label="Usage"
        tabIndex={-1}
        className="shadow-depth-4 relative w-full max-w-md rounded-2xl border border-border bg-card focus:outline-none"
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-border px-6 py-4">
          <div>
            <h2 className="font-display text-base font-semibold text-foreground">Usage</h2>
            <p className="text-xs text-muted-foreground">Token consumption &amp; cost</p>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-muted-foreground hover:bg-foreground/5 hover:text-foreground"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        {data && (
          <div className="border-b border-border px-6 py-3 text-sm">
            {dailyLimit ? (
              <>
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground">Today&apos;s queries</span>
                  <span className="tabular-nums text-foreground">
                    {fmt(usedToday)} of {fmt(dailyLimit)}
                  </span>
                </div>
                <div
                  className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted"
                  role="progressbar"
                  aria-label="Daily queries used"
                  aria-valuemin={0}
                  aria-valuemax={dailyLimit}
                  aria-valuenow={usedToday}
                >
                  <div
                    className={usedToday >= dailyLimit ? 'h-full bg-destructive-text' : 'h-full bg-primary'}
                    style={{ width: `${Math.min(100, (usedToday / dailyLimit) * 100)}%` }}
                  />
                </div>
                <p className="mt-1.5 text-xs text-muted-foreground">Resets at midnight UTC.</p>
              </>
            ) : (
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Today&apos;s queries</span>
                <span className="tabular-nums text-foreground">{fmt(usedToday)} · no daily limit</span>
              </div>
            )}
          </div>
        )}

        {/* Period selector */}
        <div className="flex gap-1.5 px-6 pt-4">
          {PERIODS.map(({ id, label }) => (
            <button
              key={id}
              onClick={() => setPeriod(id)}
              className={cn(
                'rounded-lg px-3 py-1.5 text-xs font-medium transition-colors',
                period === id
                  ? 'bg-primary/15 text-primary border border-primary/30'
                  : 'text-muted-foreground border border-border hover:bg-foreground/5 hover:text-foreground',
              )}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Stats grid */}
        <div className="grid grid-cols-2 gap-3 p-6">
          {stats.map(({ label, value, icon: Icon, color, bg }) => (
            <div
              key={label}
              className="rounded-xl border border-border bg-background/50 p-4"
            >
              <div className={cn('mb-3 flex h-8 w-8 items-center justify-center rounded-lg', bg)}>
                <Icon className={cn('h-4 w-4', color)} />
              </div>
              <p className={cn('text-2xl font-bold tabular-nums', isLoading ? 'animate-pulse text-muted-foreground' : 'text-foreground')}>
                {isLoading ? '…' : value}
              </p>
              <p className="mt-0.5 text-xs text-muted-foreground">{label}</p>
            </div>
          ))}
        </div>

        {isError && (
          <p role="alert" aria-live="assertive" className="px-6 pb-4 text-center text-xs text-destructive-text">
            Failed to load usage data.
          </p>
        )}
      </div>
    </div>
  );
}
