/**
 * AnswerSummary — the trust layer of an assistant reply, shown above the SQL.
 *
 * Non-technical users can't verify SQL, so three things carry the answer:
 *  1. the plain-English `answer` written from the executed rows,
 *  2. a `confidence` level computed from evidence (validation, self-correction,
 *     execution) with its reasons when it isn't high,
 *  3. the `assumptions` the model made — how vague terms were interpreted —
 *     which is how a reader checks the answer means what they meant.
 *
 * Renders nothing for responses that carry none of these (greetings, older
 * saved chats), so it is safe to drop into any assistant bubble.
 */
import { useState } from 'react';
import { AlertTriangle, ChevronRight, CircleCheck, CircleHelp } from 'lucide-react';
import type { ConfidenceLevel, QueryResponse } from '@/api/client';
import { cn } from '@/lib/utils';

const LEVEL: Record<ConfidenceLevel, { label: string; className: string; Icon: typeof CircleCheck }> = {
  high: { label: 'High confidence', className: 'text-success-text', Icon: CircleCheck },
  medium: { label: 'Review suggested', className: 'text-warning-text', Icon: CircleHelp },
  low: { label: 'Low confidence', className: 'text-destructive-text', Icon: AlertTriangle },
};

interface AnswerSummaryProps {
  response: Pick<QueryResponse, 'answer' | 'assumptions' | 'confidence' | 'confidence_reasons'>;
}

const AnswerSummary = ({ response }: AnswerSummaryProps) => {
  const { answer, confidence } = response;
  const assumptions = response.assumptions ?? [];
  const reasons = response.confidence_reasons ?? [];
  const [showAssumptions, setShowAssumptions] = useState(false);

  if (!answer && !confidence && assumptions.length === 0) return null;
  const level = confidence ? LEVEL[confidence] : null;

  return (
    <section aria-label="Answer" className="mb-4 space-y-3">
      {answer && <p className="text-[15px] leading-relaxed text-foreground">{answer}</p>}

      {confidence === 'low' ? (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-lg border border-destructive-border bg-destructive-bg px-3 py-2.5 text-sm text-destructive-text"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <div>
            <p className="font-medium">Don&apos;t rely on this result.</p>
            {reasons.length > 0 && <p className="mt-0.5">{reasons.join(' ')}</p>}
          </div>
        </div>
      ) : (
        level && (
          <div className="text-[13px]">
            <p className={cn('flex items-center gap-1.5 font-medium', level.className)}>
              <level.Icon className="h-3.5 w-3.5" aria-hidden="true" />
              {level.label}
            </p>
            {reasons.length > 0 && (
              <ul className="mt-1 space-y-0.5 pl-5 text-muted-foreground">
                {reasons.map((r) => (
                  <li key={r} className="list-disc">
                    {r}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )
      )}

      {assumptions.length > 0 && (
        <div className="text-[13px]">
          <button
            type="button"
            onClick={() => setShowAssumptions((v) => !v)}
            aria-expanded={showAssumptions}
            className="flex items-center gap-1 font-medium text-muted-foreground transition-colors hover:text-foreground"
          >
            <ChevronRight
              className={cn('h-3.5 w-3.5 transition-transform duration-150', showAssumptions && 'rotate-90')}
              aria-hidden="true"
            />
            How this question was interpreted ({assumptions.length})
          </button>
          {showAssumptions && (
            <ul className="mt-1.5 space-y-1 border-l border-border pl-3 text-foreground/85">
              {assumptions.map((a) => (
                <li key={a}>{renderInlineCode(a)}</li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
};

/** Render `backtick` spans (column names) as code; everything else as text. */
function renderInlineCode(text: string) {
  return text.split(/(`[^`]+`)/g).map((part, i) =>
    part.startsWith('`') && part.endsWith('`') && part.length > 2 ? (
      <code key={i} className="rounded bg-muted px-1 py-px font-mono text-[12px]">
        {part.slice(1, -1)}
      </code>
    ) : (
      part
    ),
  );
}

export default AnswerSummary;
