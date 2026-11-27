// Minimal DOM test helpers. @testing-library/react's peer @testing-library/dom
// is not installed (see setup.ts), so component tests render via react-dom
// directly and use these small helpers for queries, events and async waits.
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';

export interface Rendered {
  container: HTMLDivElement;
  unmount: () => void;
}

const mounted: Rendered[] = [];

/** Render `ui` into a fresh container attached to document.body. */
export function render(ui: ReactNode): Rendered {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root: Root = createRoot(container);
  act(() => {
    root.render(ui);
  });
  const rendered: Rendered = {
    container,
    unmount: () => {
      act(() => root.unmount());
      container.remove();
    },
  };
  mounted.push(rendered);
  return rendered;
}

/** Unmount everything rendered via `render` (call from afterEach). */
export function cleanup(): void {
  while (mounted.length) mounted.pop()!.unmount();
}

/** Poll `assertion` until it stops throwing (flushing React work between tries). */
export async function waitFor<T>(assertion: () => T, timeoutMs = 2000): Promise<T> {
  const start = Date.now();
  let lastError: unknown;
  for (;;) {
    try {
      return assertion();
    } catch (err) {
      lastError = err;
    }
    if (Date.now() - start > timeoutMs) throw lastError;
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
  }
}

/** Find the first element matching `selector` whose trimmed text equals `text`. */
export function getByText(root: ParentNode, text: string, selector = '*'): HTMLElement {
  const match = Array.from(root.querySelectorAll<HTMLElement>(selector)).find(
    (el) => el.textContent?.trim() === text && !Array.from(el.children).some((c) => c.textContent?.trim() === text),
  );
  if (!match) throw new Error(`No <${selector}> with text "${text}"`);
  return match;
}

export function queryByText(root: ParentNode, text: string, selector = '*'): HTMLElement | null {
  try {
    return getByText(root, text, selector);
  } catch {
    return null;
  }
}

/** Set an input's value the way a user would, so React's onChange fires. */
export function typeInto(input: HTMLInputElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
  act(() => {
    setter.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

export function click(el: HTMLElement): void {
  act(() => {
    el.click();
  });
}

/** Submit a form (bypassing jsdom's lack of implicit constraint validation UI). */
export async function submit(form: HTMLFormElement): Promise<void> {
  await act(async () => {
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  });
}
