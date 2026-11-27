import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import AuthPage from './AuthPage';
import { ThemeProvider } from '../context/ThemeContext';
import { render, cleanup, waitFor, getByText, queryByText, typeInto, click, submit } from '../test/dom';

const auth = vi.hoisted(() => ({
  login: vi.fn(),
  register: vi.fn(),
  verifyOTP: vi.fn(),
  resendOTP: vi.fn(),
  googleLogin: vi.fn(),
}));

const api = vi.hoisted(() => ({
  forgotPassword: vi.fn(),
  resetPassword: vi.fn(),
  parseApiError: vi.fn(),
  reactivationTokenFrom: vi.fn(),
  requestReactivation: vi.fn(),
}));

vi.mock('../context/AuthContext', () => ({ useAuth: () => auth }));
vi.mock('../api/client', () => api);
vi.mock('@react-oauth/google', () => ({ GoogleLogin: () => <div data-testid="google-login" /> }));

function renderPage() {
  return render(
    <ThemeProvider>
      <MemoryRouter initialEntries={['/auth']}>
        <Routes>
          <Route path="/auth" element={<AuthPage />} />
          <Route path="/" element={<p>Home route</p>} />
        </Routes>
      </MemoryRouter>
    </ThemeProvider>,
  );
}

const $ = <T extends Element = HTMLInputElement>(c: ParentNode, sel: string) => c.querySelector<T & Element>(sel);
const heading = (c: ParentNode) => c.querySelector('h1')?.textContent;
const form = (c: ParentNode) => $<HTMLFormElement>(c, 'form')!;
const submitButton = (c: ParentNode) => $<HTMLButtonElement>(c, '#auth-submit')!;

async function fillCredentials(c: ParentNode, email: string, password: string) {
  typeInto($(c, '#auth-email')!, email);
  typeInto($(c, '#auth-password')!, password);
}

async function switchToRegister(c: HTMLElement) {
  click(getByText(c, 'Create one', 'button'));
  await waitFor(() => expect(heading(c)).toBe('Create your account'));
}

beforeEach(() => {
  localStorage.clear();
  Object.values(auth).forEach((fn) => fn.mockReset());
  Object.values(api).forEach((fn) => fn.mockReset());
});

afterEach(() => cleanup());

describe('AuthPage', () => {
  it('lets a deactivated account send a reactivation request instead of signing in', async () => {
    const err = new Error('deactivated');
    auth.login.mockRejectedValue(err);
    api.parseApiError.mockReturnValue({ status: 403, code: 'ACCOUNT_DEACTIVATED', message: 'deactivated' });
    api.reactivationTokenFrom.mockReturnValue('react-token');
    api.requestReactivation.mockResolvedValue({ message: 'Request sent. An admin will review it.' });
    const { container } = renderPage();
    await fillCredentials(container, 'off@example.com', 'password123');
    await submit(form(container));

    await waitFor(() => expect(getByText(container, 'Send request to admin', 'button')).toBeInTheDocument());
    expect(queryByText(container, 'Home route')).toBeNull();
    const note = $<HTMLTextAreaElement>(container, '#reactivation-note')!;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(note, 'Back from leave');
      note.dispatchEvent(new Event('input', { bubbles: true }));
    });
    click(getByText(container, 'Send request to admin', 'button'));

    await waitFor(() => expect(getByText(container, 'Request sent. An admin will review it.')).toBeInTheDocument());
    expect(api.requestReactivation).toHaveBeenCalledWith('react-token', 'Back from leave');
  });

  it('tells a deactivated account its request is already pending', async () => {
    auth.login.mockRejectedValue(new Error('pending'));
    api.parseApiError.mockReturnValue({ status: 403, code: 'REACTIVATION_PENDING', message: 'pending' });
    api.reactivationTokenFrom.mockReturnValue(null);
    const { container } = renderPage();
    await fillCredentials(container, 'off@example.com', 'password123');
    await submit(form(container));

    await waitFor(() =>
      expect(container.querySelector('[role="status"]')?.textContent).toMatch(/waiting for an admin/),
    );
    expect(queryByText(container, 'Send request to admin', 'button')).toBeNull();
  });

  it('renders the sign-in form by default', () => {
    const { container } = renderPage();
    expect(heading(container)).toBe('Sign in to Vectrix');
    expect($(container, '#auth-email')).not.toBeNull();
    expect($(container, '#auth-password')).not.toBeNull();
    expect($(container, '#auth-confirm-password')).toBeNull();
    expect(submitButton(container).textContent).toBe('Sign in');
  });

  it('switches to register mode with a confirm-password field', async () => {
    const { container } = renderPage();
    await switchToRegister(container);
    expect($(container, '#auth-confirm-password')).not.toBeNull();
    expect(submitButton(container).textContent).toBe('Create account');
  });

  it('rejects mismatched passwords without calling register', async () => {
    const { container } = renderPage();
    await switchToRegister(container);
    await fillCredentials(container, 'jane@example.com', 'password123');
    typeInto($(container, '#auth-confirm-password')!, 'password124');
    await submit(form(container));

    expect(getByText(container, 'Passwords do not match')).toBeInTheDocument();
    expect(auth.register).not.toHaveBeenCalled();
  });

  it('rejects passwords shorter than 8 characters', async () => {
    const { container } = renderPage();
    await fillCredentials(container, 'jane@example.com', 'short');
    await submit(form(container));

    expect(getByText(container, 'Password must be at least 8 characters')).toBeInTheDocument();
    expect(auth.login).not.toHaveBeenCalled();
  });

  it('logs in with the entered credentials and navigates home', async () => {
    auth.login.mockResolvedValue(undefined);
    const { container } = renderPage();
    await fillCredentials(container, 'jane@example.com', 'password123');
    await submit(form(container));

    expect(auth.login).toHaveBeenCalledWith('jane@example.com', 'password123');
    await waitFor(() => expect(getByText(container, 'Home route')).toBeInTheDocument());
  });

  it('shows a cooldown and disables submit when rate limited (429)', async () => {
    const err = new Error('rate limited');
    auth.login.mockRejectedValue(err);
    api.parseApiError.mockReturnValue({
      status: 429,
      retryAfter: 30,
      message: 'Too many attempts. Try again later.',
    });
    const { container } = renderPage();
    await fillCredentials(container, 'jane@example.com', 'password123');
    await submit(form(container));

    const status = await waitFor(() => {
      const el = container.querySelector('[role="status"]');
      expect(el).not.toBeNull();
      return el!;
    });
    // "Try again later." is replaced by the live countdown.
    expect(status.textContent).toContain('Too many attempts.');
    expect(status.textContent).not.toMatch(/try again later/i);
    expect(status.textContent).toMatch(/wait\s*30s/);
    expect(submitButton(container)).toBeDisabled();
    expect(submitButton(container).textContent).toContain('Try again in 30s');
    // A 429 is shown as a cooldown, not as an error banner.
    expect(container.querySelector('[role="alert"]')).toBeNull();
    expect(api.parseApiError).toHaveBeenCalledWith(err, expect.any(String));
  });

  it('shows the backend message for non-429 failures', async () => {
    auth.login.mockRejectedValue(new Error('bad'));
    api.parseApiError.mockReturnValue({ status: 401, retryAfter: null, message: 'Invalid email or password' });
    const { container } = renderPage();
    await fillCredentials(container, 'jane@example.com', 'password123');
    await submit(form(container));

    await waitFor(() => expect(container.querySelector('[role="alert"]')?.textContent).toBe('Invalid email or password'));
    expect(submitButton(container)).not.toBeDisabled();
  });

  it('after a failed password sign-in, offers Google users a way to set a password', async () => {
    auth.login.mockRejectedValue(new Error('bad'));
    api.parseApiError.mockReturnValue({ status: 401, retryAfter: null, message: 'Invalid email or password' });
    const { container } = renderPage();
    await fillCredentials(container, 'g@gmail.com', 'password123');
    await submit(form(container));

    const link = await waitFor(() => getByText(container, 'set a password', 'button'));
    expect(container.textContent).toContain('Signed up with Google?');
    click(link);
    await waitFor(() => expect(heading(container)).toBe('Reset your password'));
    expect(container.textContent).not.toContain('Signed up with Google?');
  });

  it('"Forgot password?" switches to the reset flow and sends a code', async () => {
    api.forgotPassword.mockResolvedValue({ message: 'ok' });
    const { container } = renderPage();
    click(getByText(container, 'Forgot password?', 'button'));
    await waitFor(() => expect(heading(container)).toBe('Reset your password'));
    expect($(container, '#auth-password')).toBeNull();
    expect(submitButton(container).textContent).toBe('Send reset code');

    typeInto($(container, '#auth-email')!, 'jane@example.com');
    await submit(form(container));
    expect(api.forgotPassword).toHaveBeenCalledWith('jane@example.com');
    await waitFor(() => expect(heading(container)).toBe('Set a new password'));
    expect($(container, '#auth-otp')).not.toBeNull();
  });

  it('"Back to sign in" returns from the reset flow', async () => {
    const { container } = renderPage();
    click(getByText(container, 'Forgot password?', 'button'));
    await waitFor(() => expect(heading(container)).toBe('Reset your password'));
    click(getByText(container, 'Back to sign in', 'button'));
    await waitFor(() => expect(heading(container)).toBe('Sign in to Vectrix'));
    expect(queryByText(container, 'Back to sign in', 'button')).toBeNull();
  });
});
