import { describe, it, expect, afterEach } from 'vitest';
import AnswerSummary from './AnswerSummary';
import { render, cleanup, getByText, queryByText, click } from '../test/dom';

afterEach(() => cleanup());

const base = { answer: null, assumptions: [], confidence: null, confidence_reasons: [] };

describe('AnswerSummary', () => {
  it('renders nothing for responses without trust data (greetings, old chats)', () => {
    const { container } = render(<AnswerSummary response={base} />);
    expect(container.textContent).toBe('');
  });

  it('shows the answer before anything else and a high-confidence label', () => {
    const { container } = render(
      <AnswerSummary response={{ ...base, answer: 'Northwind had the highest revenue.', confidence: 'high' }} />,
    );
    expect(container.querySelector('p')?.textContent).toBe('Northwind had the highest revenue.');
    expect(getByText(container, 'High confidence')).toBeInTheDocument();
  });

  it('lists the reasons for a medium confidence', () => {
    const { container } = render(
      <AnswerSummary
        response={{ ...base, confidence: 'medium', confidence_reasons: ['The query ran but returned no rows.'] }}
      />,
    );
    expect(getByText(container, 'Review suggested')).toBeInTheDocument();
    expect(getByText(container, 'The query ran but returned no rows.')).toBeInTheDocument();
  });

  it('warns plainly not to rely on a low-confidence result', () => {
    const { container } = render(
      <AnswerSummary
        response={{ ...base, confidence: 'low', confidence_reasons: ['No tables in your schema matched this question.'] }}
      />,
    );
    const alert = container.querySelector('[role="alert"]');
    expect(alert?.textContent).toContain("Don't rely on this result.");
    expect(alert?.textContent).toContain('No tables in your schema matched this question.');
  });

  it('keeps assumptions collapsed until asked, and renders column names as code', () => {
    const { container } = render(
      <AnswerSummary response={{ ...base, assumptions: ['Revenue is `quantity × unit_price`.'] }} />,
    );
    const toggle = getByText(container, 'How this question was interpreted (1)', 'button');
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(queryByText(container, 'quantity × unit_price', 'code')).toBeNull();

    click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(getByText(container, 'quantity × unit_price', 'code')).toBeInTheDocument();
  });
});
