/**
 * AuthPage — Login / Register screen with Google Sign-In.
 *
 * Split layout: the form on the left, and on wide screens a worked example of
 * the product on the right (see ProductPreview) so first-time visitors learn
 * what Vectrix does before signing up. All modes, handlers and the 429
 * cooldown behaviour are unchanged.
 */
import { useState, useEffect, FormEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { GoogleLogin } from '@react-oauth/google';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import {
  forgotPassword,
  parseApiError,
  reactivationTokenFrom,
  requestReactivation,
  resetPassword,
} from '../api/client';
import { Eye, EyeOff, AlertCircle, CheckCircle2, RefreshCw, ArrowLeft, Timer, Clock } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import BrandMark from '@/components/BrandMark';
import ProductPreview from '@/features/auth/ProductPreview';
import { cn } from '@/lib/utils';

type Mode = 'login' | 'register' | 'verify' | 'forgot' | 'reset';

// Mirrors App.tsx's gating — Google Sign-In is optional, and when the client ID
// isn't configured the entire "or" block (divider + button) must not render,
// rather than offering an option that will always fail silently.
const GOOGLE_CLIENT_ID_CONFIGURED = Boolean(import.meta.env.VITE_GOOGLE_CLIENT_ID);

/** Which button a rate-limit cooldown blocks: the main form submit or "Resend code". */
type CooldownScope = 'submit' | 'resend';

interface Cooldown {
  mode: Mode;
  scope: CooldownScope;
  until: number; // epoch ms
  reason: string;
}

/** 185 → "3:05", 42 → "42s". */
const formatWait = (seconds: number): string => {
  if (seconds < 60) return `${seconds}s`;
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
};

/** Backend 429 messages end with "Try again later." — the live timer replaces that. */
const stripTryLater = (msg: string): string =>
  msg.replace(/\s*(please\s+)?try again later\.?\s*$/i, '').trim();

const submitLabel: Record<Mode, string> = {
  login: 'Sign in',
  register: 'Create account',
  verify: 'Verify email',
  forgot: 'Send reset code',
  reset: 'Reset password',
};

const headingByMode: Record<Mode, string> = {
  login: 'Sign in to Vectrix',
  register: 'Create your account',
  verify: 'Check your email',
  forgot: 'Reset your password',
  reset: 'Set a new password',
};

const AuthPage = () => {
  const { login, register, verifyOTP, resendOTP, googleLogin } = useAuth();
  const { theme, themes } = useTheme();
  const isDarkTheme = themes.find((t) => t.id === theme)?.dark ?? false;
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const redirectParam = searchParams.get('redirect');
  // Only ever navigate to a relative in-app path — never follow an
  // externally-supplied absolute URL from this query param.
  const redirectTo = redirectParam && redirectParam.startsWith('/') ? redirectParam : '/';

  const [mode, setMode] = useState<Mode>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  // A discriminated banner (rather than sniffing the message text for words
  // like "success"/"sent") so a future backend message can never flip an
  // error into success styling by accident.
  const [banner, setBanner] = useState<{ type: 'error' | 'success'; text: string } | null>(null);
  const setError = (text: string) => setBanner({ type: 'error', text });
  const setSuccess = (text: string) => setBanner({ type: 'success', text });
  const clearError = () => {
    setBanner(null);
    setShowPasswordHelp(false);
    setDeactivated(null);
  };
  const [showPasswordHelp, setShowPasswordHelp] = useState(false);
  const reducedMotion = useReducedMotion();

  // A deactivated account signed in with valid credentials: no session, but
  // (unless a request is already waiting) a short-lived token to ask the
  // admins for reactivation. 'sent' once the request went through.
  const [deactivated, setDeactivated] = useState<
    { state: 'can-request'; token: string } | { state: 'pending' } | { state: 'sent'; text: string } | null
  >(null);
  const [reactivationNote, setReactivationNote] = useState('');
  const [reactivationError, setReactivationError] = useState<string | null>(null);
  const [sendingRequest, setSendingRequest] = useState(false);

  /** Switch to the deactivated-account panel if this sign-in error is one. */
  const handleDeactivated = (err: unknown): boolean => {
    const apiErr = parseApiError(err);
    if (apiErr.code === 'REACTIVATION_PENDING') {
      setBanner(null);
      setDeactivated({ state: 'pending' });
      return true;
    }
    const token = reactivationTokenFrom(apiErr);
    if (token) {
      setBanner(null);
      setReactivationNote('');
      setReactivationError(null);
      setDeactivated({ state: 'can-request', token });
      return true;
    }
    return false;
  };

  const sendReactivationRequest = async () => {
    if (deactivated?.state !== 'can-request') return;
    setSendingRequest(true);
    setReactivationError(null);
    try {
      const res = await requestReactivation(deactivated.token, reactivationNote.trim() || undefined);
      setDeactivated({ state: 'sent', text: res.message });
    } catch (err: unknown) {
      const apiErr = parseApiError(err, 'Could not send the request. Please try again.');
      if (apiErr.status === 409) setDeactivated({ state: 'pending' });
      else setReactivationError(apiErr.message);
    } finally {
      setSendingRequest(false);
    }
  };

  // Rate-limit cooldown (HTTP 429): shows why the user is blocked and a live
  // countdown from the server's retry_after, and disables only the blocked
  // button in the mode it happened in (a login lockout doesn't block sign-up).
  const [cooldown, setCooldown] = useState<Cooldown | null>(null);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!cooldown) return;
    const id = window.setInterval(() => {
      const t = Date.now();
      setNow(t);
      if (t >= cooldown.until) setCooldown(null);
    }, 1000);
    return () => window.clearInterval(id);
  }, [cooldown]);
  const activeCooldown = cooldown && cooldown.mode === mode && cooldown.until > now ? cooldown : null;
  const secondsLeft = activeCooldown ? Math.max(1, Math.ceil((activeCooldown.until - now) / 1000)) : 0;
  const submitBlocked = activeCooldown?.scope === 'submit';
  const resendBlocked = activeCooldown?.scope === 'resend';

  /**
   * Show a failed request. For a 429 start the cooldown timer; otherwise show
   * the backend's own message instead of a generic fallback.
   */
  const showRequestError = (err: unknown, scope: CooldownScope, fallback: string): string => {
    const apiErr = parseApiError(err, fallback);
    if (apiErr.status === 429) {
      const wait = apiErr.retryAfter && apiErr.retryAfter > 0 ? apiErr.retryAfter : 60;
      const t = Date.now();
      setNow(t);
      setCooldown({
        mode,
        scope,
        until: t + wait * 1000,
        reason: stripTryLater(apiErr.message) || 'Too many attempts.',
      });
      clearError();
      return apiErr.message;
    }
    setError(apiErr.message || fallback);
    return apiErr.message;
  };

  const switchMode = (next: Mode) => {
    setMode(next);
    clearError();
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    clearError();

    if (mode === 'register' && password !== confirmPassword) {
      setError('Passwords do not match');
      return;
    }
    if (mode !== 'forgot' && mode !== 'verify' && password.length < 8) {
      setError('Password must be at least 8 characters');
      return;
    }

    setIsLoading(true);
    try {
      if (mode === 'forgot') {
        await forgotPassword(email);
        setMode('reset');
        clearError();
      } else if (mode === 'reset') {
        await resetPassword(email, otpCode, password);
        setMode('login');
        setSuccess('Password reset successfully. Please sign in with your new password.');
        setPassword('');
      } else if (mode === 'verify') {
        await verifyOTP(email, otpCode);
        navigate(redirectTo);
      } else if (mode === 'login') {
        await login(email, password);
        navigate(redirectTo);
      } else {
        await register(email, password, fullName || undefined);
        setMode('verify');
        clearError();
      }
    } catch (err: unknown) {
      if (mode === 'login' && handleDeactivated(err)) return;
      const msg = showRequestError(err, 'submit', 'Something went wrong. Please try again.');
      // A Google sign-up has no password until they set one; the API answers
      // a generic 401 (no account enumeration), so offer both ways back in.
      if (mode === 'login' && parseApiError(err).status === 401) setShowPasswordHelp(true);
      if (msg.includes('Unverified email')) {
        setMode('verify');
      }
    } finally {
      setIsLoading(false);
    }
  };

  const handleResendOTP = async () => {
    setIsLoading(true);
    clearError();
    try {
      await resendOTP(email);
      setSuccess('A new verification code has been sent to your email.');
    } catch (err: unknown) {
      showRequestError(err, 'resend', 'Failed to resend code. Please try again.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleGoogleSuccess = async (credentialResponse: { credential?: string }) => {
    if (!credentialResponse.credential) return;
    setIsLoading(true);
    clearError();
    try {
      await googleLogin(credentialResponse.credential);
      navigate(redirectTo);
    } catch (err: unknown) {
      if (!handleDeactivated(err)) setError('Google sign-in failed. Please try again.');
    } finally {
      setIsLoading(false);
    }
  };

  const subtitle = (() => {
    switch (mode) {
      case 'login':
        return 'Welcome back. Enter your details to continue.';
      case 'register':
        return 'Start asking questions of your own database.';
      case 'verify':
        return (
          <>
            We sent a 6-digit code to <span className="font-medium text-foreground">{email}</span>.
          </>
        );
      case 'forgot':
        return "Enter your account email and we'll send you a reset code.";
      case 'reset':
        return (
          <>
            Enter the code sent to <span className="font-medium text-foreground">{email}</span> and choose a new
            password.
          </>
        );
    }
  })();

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-background">
      <div className="grid min-h-full lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
        {/* ── Form column ─────────────────────────────────────────────── */}
        <div className="flex min-h-full flex-col bg-card px-6 py-6 sm:px-10">
          <div className="flex items-center gap-2.5">
            <BrandMark className="h-7 w-7" />
            <span className="text-[15px] font-semibold tracking-tight text-foreground">Vectrix</span>
          </div>

          <div className="flex flex-1 items-center justify-center py-12">
            <div className="w-full max-w-[360px]">
              <AnimatePresence mode="wait" initial={false}>
                <motion.div
                  key={mode}
                  initial={{ opacity: 0, y: reducedMotion ? 0 : 6 }}
                  animate={{ opacity: 1, y: 0, transition: { duration: reducedMotion ? 0.1 : 0.2, ease: [0.16, 1, 0.3, 1] } }}
                  exit={{ opacity: 0, transition: { duration: 0.1 } }}
                >
                  <h1 className="text-2xl font-semibold tracking-[-0.02em] text-foreground">{headingByMode[mode]}</h1>
                  <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{subtitle}</p>

                  {banner && (
                    <div
                      role="alert"
                      className={cn(
                        'mt-6 flex items-start gap-2.5 rounded-lg border px-3 py-2.5 text-sm',
                        banner.type === 'error'
                          ? 'animate-shake border-destructive-border bg-destructive-bg text-destructive-text'
                          : 'border-success-border bg-success-bg text-success-text',
                      )}
                    >
                      {banner.type === 'error' ? (
                        <AlertCircle size={16} className="mt-0.5 shrink-0" />
                      ) : (
                        <CheckCircle2 size={16} className="mt-0.5 shrink-0" />
                      )}
                      <span>{banner.text}</span>
                    </div>
                  )}

                  {deactivated && mode === 'login' && (
                    <div className="mt-6 flex flex-col gap-3" aria-live="polite">
                      {deactivated.state === 'sent' ? (
                        <div
                          role="status"
                          className="flex items-start gap-2.5 rounded-lg border border-success-border bg-success-bg px-3 py-2.5 text-sm text-success-text"
                        >
                          <CheckCircle2 size={16} className="mt-0.5 shrink-0" />
                          <span>{deactivated.text}</span>
                        </div>
                      ) : deactivated.state === 'pending' ? (
                        <div
                          role="status"
                          className="flex items-start gap-2.5 rounded-lg border border-info-border bg-info-bg px-3 py-2.5 text-sm text-info-text"
                        >
                          <Clock size={16} className="mt-0.5 shrink-0" />
                          <span>
                            This account is deactivated. Your reactivation request is waiting for an admin, and
                            you&apos;ll get an email when they decide.
                          </span>
                        </div>
                      ) : (
                        <>
                          <div
                            role="alert"
                            className="flex items-start gap-2.5 rounded-lg border border-warning-border bg-warning-bg px-3 py-2.5 text-sm text-warning-text"
                          >
                            <AlertCircle size={16} className="mt-0.5 shrink-0" />
                            <span>
                              This account is deactivated. Send a request and an admin will review it. You&apos;ll get
                              an email with their decision.
                            </span>
                          </div>
                          <div className="flex flex-col gap-1.5">
                            <Label htmlFor="reactivation-note">Message to the admin (optional)</Label>
                            <Textarea
                              id="reactivation-note"
                              rows={3}
                              maxLength={1000}
                              value={reactivationNote}
                              onChange={(e) => setReactivationNote(e.target.value)}
                              placeholder="Why should your account be reactivated?"
                            />
                          </div>
                          {reactivationError && (
                            <p role="alert" className="text-sm text-destructive-text">
                              {reactivationError}
                            </p>
                          )}
                          <Button type="button" onClick={sendReactivationRequest} disabled={sendingRequest}>
                            {sendingRequest ? 'Sending…' : 'Send request to admin'}
                          </Button>
                        </>
                      )}
                    </div>
                  )}

                  {showPasswordHelp && banner?.type === 'error' && mode === 'login' && (
                    <p className="mt-2 text-sm text-muted-foreground">
                      Signed up with Google? Use Sign in with Google, or{' '}
                      <button
                        type="button"
                        onClick={() => switchMode('forgot')}
                        className="font-medium text-primary hover:underline hover:underline-offset-2"
                      >
                        set a password
                      </button>{' '}
                      with a code sent to your email.
                    </p>
                  )}

                  {activeCooldown && (
                    <div
                      role="status"
                      aria-live="polite"
                      className="mt-6 flex items-start gap-2.5 rounded-lg border border-warning-border bg-warning-bg px-3 py-2.5 text-sm text-warning-text"
                    >
                      <Timer size={16} className="mt-0.5 shrink-0" />
                      <div className="flex-1">
                        <p className="font-medium">{activeCooldown.reason}</p>
                        <p className="mt-0.5">
                          For your account&apos;s security, please wait{' '}
                          <span className="font-semibold tabular-nums">{formatWait(secondsLeft)}</span> before trying
                          again.
                        </p>
                      </div>
                    </div>
                  )}

                  <form onSubmit={handleSubmit} className="mt-6 flex flex-col gap-4">
                    {mode === 'register' && (
                      <div className="flex flex-col gap-1.5">
                        <Label htmlFor="auth-fullname">
                          Full name <span className="font-normal text-muted-foreground">(optional)</span>
                        </Label>
                        <Input
                          id="auth-fullname"
                          type="text"
                          placeholder="Jane Doe"
                          value={fullName}
                          onChange={(e) => setFullName(e.target.value)}
                          autoComplete="name"
                        />
                      </div>
                    )}

                    {(mode === 'login' || mode === 'register' || mode === 'forgot') && (
                      <div className="flex flex-col gap-1.5">
                        <Label htmlFor="auth-email">Work email</Label>
                        <Input
                          id="auth-email"
                          type="email"
                          placeholder="you@company.com"
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                          required
                          autoComplete="email"
                          autoFocus
                        />
                      </div>
                    )}

                    {(mode === 'verify' || mode === 'reset') && (
                      <div className="flex flex-col gap-1.5">
                        <Label htmlFor="auth-otp">Verification code</Label>
                        <Input
                          id="auth-otp"
                          type="text"
                          inputMode="numeric"
                          className="h-11 text-center font-mono text-lg tracking-[0.4em]"
                          placeholder="000000"
                          value={otpCode}
                          onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                          required
                          autoComplete="one-time-code"
                          autoFocus
                        />
                      </div>
                    )}

                    {(mode === 'login' || mode === 'register' || mode === 'reset') && (
                      <div className="flex flex-col gap-1.5">
                        <div className="flex items-center justify-between">
                          <Label htmlFor="auth-password">{mode === 'reset' ? 'New password' : 'Password'}</Label>
                          {mode === 'login' && (
                            <button
                              type="button"
                              onClick={() => switchMode('forgot')}
                              className="text-xs font-medium text-primary hover:underline hover:underline-offset-2"
                            >
                              Forgot password?
                            </button>
                          )}
                        </div>
                        <div className="relative">
                          <Input
                            id="auth-password"
                            type={showPassword ? 'text' : 'password'}
                            className="pr-10"
                            placeholder={mode === 'login' ? '' : 'At least 8 characters'}
                            value={password}
                            onChange={(e) => setPassword(e.target.value)}
                            required
                            autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                          />
                          <button
                            type="button"
                            onClick={() => setShowPassword((v) => !v)}
                            tabIndex={-1}
                            aria-label={showPassword ? 'Hide password' : 'Show password'}
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-muted-foreground transition-colors hover:text-foreground"
                          >
                            {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                          </button>
                        </div>
                      </div>
                    )}

                    {mode === 'register' && (
                      <div className="flex flex-col gap-1.5">
                        <Label htmlFor="auth-confirm-password">Confirm password</Label>
                        <Input
                          id="auth-confirm-password"
                          type={showPassword ? 'text' : 'password'}
                          value={confirmPassword}
                          onChange={(e) => setConfirmPassword(e.target.value)}
                          required
                          autoComplete="new-password"
                        />
                      </div>
                    )}

                    <Button id="auth-submit" type="submit" disabled={isLoading || submitBlocked} size="lg" className="mt-2 w-full">
                      {isLoading ? (
                        <span
                          className="h-4 w-4 animate-spin rounded-full border-2 border-primary-foreground/30 border-t-primary-foreground"
                          aria-label="Working"
                        />
                      ) : submitBlocked ? (
                        <>
                          <Timer size={16} />
                          Try again in {formatWait(secondsLeft)}
                        </>
                      ) : (
                        submitLabel[mode]
                      )}
                    </Button>

                    {(mode === 'verify' || mode === 'reset') && (
                      <Button
                        type="button"
                        variant="outline"
                        disabled={isLoading || resendBlocked}
                        onClick={handleResendOTP}
                        className="w-full"
                      >
                        {resendBlocked ? <Timer size={16} /> : <RefreshCw size={16} />}
                        {resendBlocked ? `Resend available in ${formatWait(secondsLeft)}` : 'Resend code'}
                      </Button>
                    )}
                  </form>

                  {(mode === 'login' || mode === 'register') && GOOGLE_CLIENT_ID_CONFIGURED && (
                    <>
                      <div className="my-6 flex items-center gap-3 text-xs text-muted-foreground">
                        <span className="h-px flex-1 bg-border" />
                        or
                        <span className="h-px flex-1 bg-border" />
                      </div>
                      <div className="flex justify-center">
                        <GoogleLogin
                          onSuccess={handleGoogleSuccess}
                          onError={() => setError('Google sign-in was cancelled or failed')}
                          theme={isDarkTheme ? 'filled_black' : 'outline'}
                          shape="rectangular"
                          size="large"
                          text={mode === 'login' ? 'signin_with' : 'signup_with'}
                          width="360"
                        />
                      </div>
                    </>
                  )}

                  {mode === 'login' || mode === 'register' ? (
                    <p className="mt-8 text-sm text-muted-foreground">
                      {mode === 'login' ? "Don't have an account? " : 'Already have an account? '}
                      <button
                        type="button"
                        className="font-medium text-primary hover:underline hover:underline-offset-2"
                        onClick={() => switchMode(mode === 'login' ? 'register' : 'login')}
                      >
                        {mode === 'login' ? 'Create one' : 'Sign in'}
                      </button>
                    </p>
                  ) : (
                    <button
                      type="button"
                      className="mt-8 flex items-center gap-1.5 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
                      onClick={() => switchMode('login')}
                    >
                      <ArrowLeft size={15} />
                      Back to sign in
                    </button>
                  )}
                </motion.div>
              </AnimatePresence>
            </div>
          </div>

          <p className="text-xs text-muted-foreground">Where natural language meets your schema.</p>
        </div>

        {/* ── Product explanation (wide screens) ──────────────────────── */}
        <aside className="hidden items-center border-l border-border bg-background px-12 py-10 lg:flex xl:px-20">
          <ProductPreview />
        </aside>
      </div>
    </div>
  );
};

export default AuthPage;
