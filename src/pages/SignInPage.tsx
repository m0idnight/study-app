import { useState } from 'react';
import { Eye, EyeOff, Loader2 } from 'lucide-react';
import type { User } from 'firebase/auth';
import { NoticeBanner, ShellyBunnyBadge } from '../components/ShellyPrimitives';
import {
  resendVerificationEmail,
  resetPasswordEmail,
  signInWithEmail,
  signUpWithEmail,
} from '../lib/firebase';

interface SignInPageProps {
  onGoogleSignIn: () => Promise<boolean>;
  unverifiedUser?: User | null;
  onRefreshVerification?: () => Promise<boolean | void>;
  onSignOut?: () => Promise<void>;
}

function friendlyAuthError(err: unknown, flow: 'email' | 'google' = 'email'): string {
  const code = (err as { code?: string })?.code ?? '';
  const host = typeof window !== 'undefined' ? window.location.hostname : 'this domain';
  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Incorrect email or password. If you originally signed up with Google, tap Forgot password? to set a password for this email, or create a new account.';
    case 'auth/invalid-email':
      return 'Please enter a valid email address.';
    case 'auth/email-already-in-use':
      return 'An account with this email already exists. Switch to Sign in (or tap Forgot password? if you previously used Google).';
    case 'auth/weak-password':
      return 'Please choose a password with at least 6 characters.';
    case 'auth/too-many-requests':
      return 'Too many attempts right now. Please wait a moment and try again.';
    case 'auth/unauthorized-domain':
      return `Sign-in is not enabled for "${host}" yet. Add "${host}" in Firebase Console → Authentication → Settings → Authorized domains, then refresh and try again.`;
    case 'auth/popup-blocked':
      return 'Your browser blocked the Google sign-in popup. Please allow popups for this site and tap Continue with Google again.';
    case 'auth/account-exists-with-different-credential':
      return 'An account with this email already exists using a different sign-in method (for example, email & password).';
    case 'auth/network-request-failed':
      return 'Could not reach sign-in servers. Please check your internet connection and try again.';
    case 'auth/operation-not-allowed':
      return flow === 'google'
        ? 'Google sign-in is not turned on yet in Firebase Console → Authentication → Sign-in method.'
        : 'Email & password sign-in is still disabled in Firebase. Make sure you toggled Email/Password ON and clicked Save in Firebase Console → Authentication → Sign-in method.';
    case 'auth/internal-error':
      return 'Sign-in hit a temporary error. Please refresh the page and try again.';
    default:
      return code
        ? `Sign-in could not complete (${code}). Please try again.`
        : 'Could not sign in right now. Please try again.';
  }
}

export function SignInPage({
  onGoogleSignIn,
  unverifiedUser,
  onRefreshVerification,
  onSignOut,
}: SignInPageProps) {
  const [authMode, setAuthMode] = useState<'sign-in' | 'sign-up'>('sign-in');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState<'email' | 'google' | 'reset' | 'verify' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setError(null);
    setInfo(null);

    const trimmedEmail = email.trim().toLowerCase();
    if (!trimmedEmail || !password) {
      setError('Please enter both your email and password.');
      return;
    }
    if (authMode === 'sign-up' && password.length < 6) {
      setError('Please choose a password with at least 6 characters.');
      return;
    }

    setBusy('email');
    try {
      // Only run disposable/MX domain validation on sign-up (never block existing sign-ins or cold-start servers)
      if (authMode === 'sign-up') {
        const controller = new AbortController();
        const timeoutId = window.setTimeout(() => controller.abort(), 5000);
        try {
          const valRes = await fetch('/api/auth/validate-email', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email: trimmedEmail }),
            signal: controller.signal,
          });
          if (valRes.status >= 400 && valRes.status < 500) {
            const valData = await valRes.json().catch(() => ({}));
            setError(valData.error || 'Please enter a real, existing email address.');
            return;
          }
        } catch {
          // If server validation times out or wakes from sleep, fall through to Firebase Auth directly
        } finally {
          window.clearTimeout(timeoutId);
        }

        await signUpWithEmail(name, trimmedEmail, password);
        setInfo('Account created! Please check your email inbox and click the verification link to unlock Shelly.');
      } else {
        await signInWithEmail(trimmedEmail, password);
      }
    } catch (err) {
      setError(friendlyAuthError(err));
    } finally {
      setBusy(null);
    }
  };

  const handleForgotPassword = async () => {
    setError(null);
    setInfo(null);
    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      setError('Enter your email address above first, then click Forgot password.');
      return;
    }
    setBusy('reset');
    try {
      await resetPasswordEmail(trimmedEmail);
      setInfo('Password reset link sent! Check your email inbox.');
    } catch (err) {
      setError(friendlyAuthError(err));
    } finally {
      setBusy(null);
    }
  };

  const handleGoogleClick = async () => {
    if (busy) return;
    setError(null);
    setInfo(null);
    setBusy('google');
    try {
      await onGoogleSignIn();
    } catch (err) {
      const code = (err as { code?: string })?.code ?? '';
      const msg = err instanceof Error ? err.message : '';
      if (
        code !== 'auth/popup-closed-by-user' &&
        code !== 'auth/cancelled-popup-request' &&
        !/popup-closed-by-user|cancelled-popup-request/i.test(msg)
      ) {
        setError(friendlyAuthError(err, 'google'));
      }
    } finally {
      setBusy(null);
    }
  };

  const handleResend = async () => {
    if (!unverifiedUser || busy) return;
    setError(null);
    setInfo(null);
    setBusy('verify');
    try {
      await resendVerificationEmail(unverifiedUser);
      setInfo('Verification email sent! Please check your inbox and spam folder.');
    } catch {
      setError('Could not resend the verification email right now. Please wait a moment and try again.');
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="min-h-[calc(100vh-3rem)] flex flex-col items-center justify-center py-8 px-2">
      {/* Neat centered card matching dashboard pinky gingham aesthetic */}
      <section className="w-full max-w-[440px] rounded-[18px] border border-[#f0d9e1] bg-[#fffdfb] shadow-[0_14px_40px_rgba(166,95,123,0.1)] overflow-hidden">
        {/* Soft gingham top strip with 'shelly' behind the overlapping study corner bunny */}
        <div
          className="relative h-[116px] border-b border-[#f0dce4] flex items-center justify-center"
          style={{
            backgroundColor: '#f9e8ed',
            backgroundImage:
              'linear-gradient(45deg, rgba(255,255,255,0.55) 25%, transparent 25%), linear-gradient(-45deg, rgba(255,255,255,0.55) 25%, transparent 25%), linear-gradient(45deg, transparent 75%, rgba(255,255,255,0.55) 75%), linear-gradient(-45deg, transparent 75%, rgba(255,255,255,0.55) 75%)',
            backgroundSize: '26px 26px',
            backgroundPosition: '0 0, 0 13px, 13px -13px, -13px 0',
          }}
        >
          <span
            aria-hidden="true"
            className="shelly-display select-none pointer-events-none text-[58px] font-bold tracking-[0.06em] text-[#c97e9a]/35 leading-none -mt-5"
          >
            shelly
          </span>
          <span
            aria-hidden="true"
            className="absolute top-3 left-5 text-[#d69bb0] text-lg opacity-80"
          >
            ✿
          </span>
          <span
            aria-hidden="true"
            className="absolute top-3 right-5 text-[#d69bb0] text-lg opacity-80"
          >
            ୨୧
          </span>
          <div className="absolute left-1/2 -bottom-11 -translate-x-1/2 z-10">
            <ShellyBunnyBadge
              size="md"
              className="!w-24 !h-24 border-[3px] border-[#fffdfb] shadow-[0_6px_16px_rgba(166,95,123,0.14)]"
            />
          </div>
        </div>

        <div className="px-6 sm:px-8 pt-14 pb-8">
          {unverifiedUser ? (
            <div className="space-y-5 text-center">
              <div>
                <span className="heading-kicker">ALMOST THERE</span>
                <h1 className="shelly-display mt-1.5 mb-2 text-[26px] font-bold text-[#393236]">
                  verify your email <span className="text-[#d58ba6] text-xl">୨୧</span>
                </h1>
                <p className="text-[13px] text-[#8c7380] leading-relaxed">
                  We sent a verification link to{' '}
                  <strong className="text-[#594650] break-all">{unverifiedUser.email}</strong>.
                  Click it to unlock your study corner.
                </p>
              </div>

              {error && <NoticeBanner tone="error" message={error} onDismiss={() => setError(null)} />}
              {info && <NoticeBanner tone="success" message={info} onDismiss={() => setInfo(null)} />}

              <div className="space-y-2.5 pt-1">
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={async () => {
                    setBusy('verify');
                    setError(null);
                    try {
                      const ok = await onRefreshVerification?.();
                      if (ok === false) {
                        setError("We haven't detected your verification yet. Open the link in your email inbox (or spam folder), then tap again.");
                      }
                    } catch {
                      setError('Could not check verification right now. Please try again.');
                    } finally {
                      setBusy(null);
                    }
                  }}
                  className="w-full min-h-[46px] px-5 rounded-[8px] border border-[#d99bb0] bg-[#e7a1b9] hover:bg-[#d68ba6] text-white text-sm font-extrabold cursor-pointer disabled:opacity-60 transition-colors"
                >
                  {busy === 'verify' ? 'Checking...' : "I've verified — continue"}
                </button>
                <div className="flex items-center justify-center gap-4 pt-1">
                  <button
                    type="button"
                    disabled={busy !== null}
                    onClick={handleResend}
                    className="text-xs font-bold text-[#a65f7b] hover:underline bg-transparent border-0 cursor-pointer disabled:opacity-60"
                  >
                    Resend email
                  </button>
                  <span aria-hidden="true" className="text-[#e4cbd5]">·</span>
                  <button
                    type="button"
                    onClick={() => onSignOut?.()}
                    className="text-xs font-bold text-[#9b8490] hover:text-[#a65f7b] bg-transparent border-0 cursor-pointer"
                  >
                    Use another account
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-5">
              {/* Heading */}
              <div className="text-center">
                <span className="heading-kicker">YOUR STUDY CORNER</span>
                <h1 className="shelly-display mt-1.5 text-[27px] font-bold text-[#393236] leading-tight">
                  {authMode === 'sign-in' ? 'welcome back' : 'create account'}{' '}
                  <span className="text-[#d58ba6] text-xl">୨୧</span>
                </h1>
                <p className="mt-1 text-[12.5px] text-[#9b8490]">
                  Sign in to access your study sets and progress.
                </p>
              </div>

              {/* Clean centered tabs */}
              <div className="grid grid-cols-2 border-b border-[#f0e1e6]">
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode('sign-in');
                    setError(null);
                    setInfo(null);
                  }}
                  className={`pb-2.5 text-[13px] font-bold border-b-2 transition-colors cursor-pointer bg-transparent ${
                    authMode === 'sign-in'
                      ? 'border-[#bd7792] text-[#6f5260]'
                      : 'border-transparent text-[#a39199] hover:text-[#6f5260]'
                  }`}
                  style={{ fontFamily: 'Georgia, serif' }}
                >
                  Sign in
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode('sign-up');
                    setError(null);
                    setInfo(null);
                  }}
                  className={`pb-2.5 text-[13px] font-bold border-b-2 transition-colors cursor-pointer bg-transparent ${
                    authMode === 'sign-up'
                      ? 'border-[#bd7792] text-[#6f5260]'
                      : 'border-transparent text-[#a39199] hover:text-[#6f5260]'
                  }`}
                  style={{ fontFamily: 'Georgia, serif' }}
                >
                  Create account
                </button>
              </div>

              {error && <NoticeBanner tone="error" message={error} onDismiss={() => setError(null)} />}
              {info && <NoticeBanner tone="success" message={info} onDismiss={() => setInfo(null)} />}

              {/* Form */}
              <form onSubmit={handleEmailSubmit} className="space-y-3.5">
                {authMode === 'sign-up' && (
                  <div>
                    <label
                      htmlFor="shelly-auth-name"
                      className="block text-xs font-bold text-[#6f5260] mb-1.5"
                    >
                      Name
                    </label>
                    <input
                      id="shelly-auth-name"
                      type="text"
                      autoComplete="name"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="Your name"
                      className="w-full min-h-[44px] px-3.5 rounded-[8px] border border-[#e8cbd7] bg-white text-sm text-[#594650] placeholder:text-[#bfa6b2] focus:border-[#d58ba6] transition-colors"
                    />
                  </div>
                )}

                <div>
                  <label
                    htmlFor="shelly-auth-email"
                    className="block text-xs font-bold text-[#6f5260] mb-1.5"
                  >
                    Email
                  </label>
                  <input
                    id="shelly-auth-email"
                    type="email"
                    inputMode="email"
                    required
                    autoComplete="email"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="Enter your email"
                    className="w-full min-h-[44px] px-3.5 rounded-[8px] border border-[#e8cbd7] bg-white text-sm text-[#594650] placeholder:text-[#bfa6b2] focus:border-[#d58ba6] transition-colors"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label
                      htmlFor="shelly-auth-password"
                      className="block text-xs font-bold text-[#6f5260]"
                    >
                      Password
                    </label>
                    {authMode === 'sign-in' && (
                      <button
                        type="button"
                        onClick={handleForgotPassword}
                        disabled={busy !== null}
                        className="text-[11px] font-bold text-[#a65f7b] hover:underline bg-transparent border-0 p-0 cursor-pointer"
                      >
                        Forgot password?
                      </button>
                    )}
                  </div>
                  <div className="relative">
                    <input
                      id="shelly-auth-password"
                      type={showPassword ? 'text' : 'password'}
                      required
                      minLength={authMode === 'sign-up' ? 6 : undefined}
                      autoComplete={authMode === 'sign-in' ? 'current-password' : 'new-password'}
                      autoCapitalize="none"
                      autoCorrect="off"
                      spellCheck={false}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={authMode === 'sign-up' ? 'At least 6 characters' : 'Enter your password'}
                      className="w-full min-h-[44px] pl-3.5 pr-11 rounded-[8px] border border-[#e8cbd7] bg-white text-sm text-[#594650] placeholder:text-[#bfa6b2] focus:border-[#d58ba6] transition-colors"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 flex items-center justify-center text-[#9b8490] hover:text-[#a65f7b] bg-transparent border-0 cursor-pointer"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={busy !== null}
                  className="w-full min-h-[46px] mt-1 px-5 rounded-[8px] border border-[#d99bb0] bg-[#e7a1b9] hover:bg-[#d68ba6] text-white text-sm font-extrabold transition-colors inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-65 shadow-[0_6px_16px_rgba(166,95,123,0.16)]"
                >
                  {busy === 'email' ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>{authMode === 'sign-in' ? 'Signing in...' : 'Creating account...'}</span>
                    </>
                  ) : (
                    <span>{authMode === 'sign-in' ? 'Sign in' : 'Create account'}</span>
                  )}
                </button>
              </form>

              {/* Divider */}
              <div className="flex items-center gap-3 text-[#b49ba8] text-[11px] font-bold">
                <span className="flex-1 h-px bg-[#f0e1e6]" />
                <span>or</span>
                <span className="flex-1 h-px bg-[#f0e1e6]" />
              </div>

              {/* Google sign-in */}
              <button
                type="button"
                disabled={busy !== null}
                onClick={handleGoogleClick}
                className="w-full min-h-[44px] px-5 rounded-[8px] border border-[#e8cbd7] bg-white hover:bg-[#fceaf0] text-[#6f5260] text-sm font-extrabold transition-colors inline-flex items-center justify-center gap-3 cursor-pointer disabled:opacity-65"
              >
                {busy === 'google' ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin text-[#a65f7b]" />
                    <span>Signing in...</span>
                  </>
                ) : (
                  <>
                    <svg viewBox="0 0 24 24" className="w-4 h-4 shrink-0" aria-hidden="true">
                      <path
                        fill="#4285F4"
                        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                      />
                      <path
                        fill="#34A853"
                        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                      />
                      <path
                        fill="#FBBC05"
                        d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
                      />
                      <path
                        fill="#EA4335"
                        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                      />
                    </svg>
                    <span>Continue with Google</span>
                  </>
                )}
              </button>
            </div>
          )}
        </div>
      </section>

      <p className="mt-6 text-[11px] text-[#a88d99] text-center">
        A gentle space to learn and grow <span aria-hidden="true" className="text-[#e7a1b9]">✿</span>
      </p>
    </div>
  );
}
