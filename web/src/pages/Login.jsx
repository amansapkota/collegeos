import { useState } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import {
  Eye, EyeOff, Mail, UserRound, LockKeyhole, ArrowRight, ArrowLeft, GraduationCap, ClipboardCheck,
  Award, Wallet, Sparkles, ShieldCheck, CircleAlert,
} from 'lucide-react';

import { useAuth } from '../context/AuthContext';
import { Spinner, useToast } from '../components/ui';
import api from '../lib/api';
import { initials } from '../lib/format';

const HIGHLIGHTS = [
  { icon: GraduationCap, title: 'Learning', text: 'Classes, notes, assignments and online quizzes' },
  { icon: ClipboardCheck, title: 'Attendance', text: 'Registers in seconds, alerts to parents' },
  { icon: Award, title: 'Results', text: 'Marks to GPA, rank and transcript, automatically' },
  { icon: Wallet, title: 'Fees', text: 'Invoices and online payment by eSewa or Khalti' },
];

function IconInput({ icon: Icon, trailing, ...props }) {
  return (
    <div className="relative">
      <Icon className="pointer-events-none absolute left-3.5 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-ink-400" aria-hidden />
      <input {...props} className={`input h-12 pl-11 ${trailing ? 'pr-11' : ''}`} />
      {trailing}
    </div>
  );
}

export default function Login() {
  const { signIn, branding } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const toast = useToast();

  const [mode, setMode] = useState('signin');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [logoBroken, setLogoBroken] = useState(false);

  const name = (branding && branding.name) || 'Astra College';

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (mode === 'signin') {
        await signIn(username.trim(), password);
        const to = (location.state && location.state.from) || '/dashboard';
        navigate(to === '/' ? '/dashboard' : to, { replace: true });
      } else {
        const result = await api.post('/auth/forgot-password', { email: email.trim() });
        toast.success(result.message);
        setMode('signin');
      }
    } catch (err) {
      setError(err.message || 'Sign in failed');
    } finally {
      setBusy(false);
    }
  };

  const logo = branding && branding.logoUrl && !logoBroken
    ? <img src={branding.logoUrl} alt={name} onError={() => setLogoBroken(true)} className="h-9 w-auto max-w-[220px] object-contain object-left" />
    : (
      <span className="flex items-center gap-2.5">
        <span className="grid h-9 w-9 place-items-center rounded-xl bg-gradient-to-br from-brand-500 to-brand-800 font-bold text-white">{initials(name)}</span>
        <span className="font-semibold text-white">{name}</span>
      </span>
    );

  return (
    <div className="grid grid-cols-1 min-h-full bg-white dark:bg-ink-950 lg:grid-cols-[1.1fr_1fr]">
      {/* Brand panel ------------------------------------------------------ */}
      <div className="relative hidden overflow-hidden lg:flex lg:flex-col lg:justify-between lg:p-12" style={{ background: 'linear-gradient(145deg, #0f3a8f 0%, #082459 45%, #020a1f 100%)' }}>
        <div className="login-orb login-orb-a" aria-hidden />
        <div className="login-orb login-orb-b" aria-hidden />
        <div
          className="pointer-events-none absolute inset-0 opacity-[0.07]"
          style={{ backgroundImage: 'linear-gradient(rgba(255,255,255,.7) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,.7) 1px, transparent 1px)', backgroundSize: '44px 44px', maskImage: 'radial-gradient(ellipse at 30% 40%, black, transparent 70%)' }}
          aria-hidden
        />

        <a href="/" className="relative z-10 w-fit">{logo}</a>

        <div className="relative z-10 max-w-lg">
          <span className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/[0.06] px-3 py-1 text-xs font-medium text-cyanstar-400 backdrop-blur">
            <Sparkles className="h-3.5 w-3.5" /> College ERP + LMS with built-in AI
          </span>
          <h1 className="mt-5 text-[2.6rem] font-semibold leading-[1.1] tracking-tight text-white text-balance">
            One platform for the entire institution.
          </h1>
          <p className="mt-4 text-[15px] leading-relaxed text-white/65">
            Students, teachers, parents and the administration — admissions to transcripts, attendance to payroll — working from the same live records.
          </p>

          <div className="mt-8 grid grid-cols-2 gap-3">
            {HIGHLIGHTS.map(({ icon: Icon, title, text }) => (
              <div key={title} className="rounded-2xl border border-white/10 bg-white/[0.04] p-4 backdrop-blur transition hover:border-white/20 hover:bg-white/[0.07]">
                <span className="grid h-9 w-9 place-items-center rounded-xl bg-gradient-to-br from-cyanstar-400/25 to-brand-500/25 text-cyanstar-400 ring-1 ring-inset ring-white/10">
                  <Icon className="h-[18px] w-[18px]" strokeWidth={1.8} />
                </span>
                <p className="mt-3 text-sm font-semibold text-white">{title}</p>
                <p className="mt-0.5 text-xs leading-relaxed text-white/55">{text}</p>
              </div>
            ))}
          </div>
        </div>

        <div className="relative z-10 flex items-center justify-between text-xs text-white/40">
          <span className="inline-flex items-center gap-1.5"><ShieldCheck className="h-3.5 w-3.5" /> Encrypted connection · role-based access</span>
          <span>Powered by Astra Cloud</span>
        </div>
      </div>

      {/* Form ---------------------------------------------------------------- */}
      <div className="relative flex items-center justify-center px-5 py-12 sm:px-10">
        <div className="brand-wash pointer-events-none absolute inset-0 lg:hidden" aria-hidden />
        <div className="relative w-full max-w-[400px] animate-page">
          <div className="mb-10 lg:hidden">
            <div className="inline-block rounded-2xl bg-ink-950 px-4 py-3">{logo}</div>
          </div>

          <h2 className="text-[1.75rem] font-semibold tracking-tight text-ink-900 dark:text-white">
            {mode === 'signin' ? 'Welcome back' : 'Reset your password'}
          </h2>
          <p className="mt-2 text-sm text-ink-500">
            {mode === 'signin'
              ? `Sign in with the account issued to you by ${name}.`
              : 'Enter your email and we will send you a link to choose a new password.'}
          </p>

          <form onSubmit={submit} className="mt-8 space-y-5">
            {error && (
              <div role="alert" className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 px-3.5 py-3 text-sm text-red-800 dark:border-red-500/20 dark:bg-red-500/10 dark:text-red-200">
                <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" /> {error}
              </div>
            )}

            {mode === 'signin' ? (
              <>
                <div>
                  <label className="label" htmlFor="login-user">Username or email</label>
                  <IconInput
                    id="login-user"
                    icon={UserRound}
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    autoComplete="username"
                    autoFocus
                    required
                    placeholder="e.g. sabina01"
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between">
                    <label className="label" htmlFor="login-pass">Password</label>
                    <button type="button" className="mb-1.5 text-xs font-medium text-brand-600 hover:text-brand-700 dark:text-brand-300" onClick={() => { setMode('forgot'); setError(null); }}>
                      Forgot password?
                    </button>
                  </div>
                  <IconInput
                    id="login-pass"
                    icon={LockKeyhole}
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    autoComplete="current-password"
                    required
                    placeholder="Your password"
                    trailing={(
                      <button
                        type="button"
                        onClick={() => setShowPassword((s) => !s)}
                        className="absolute right-2 top-1/2 grid h-8 w-8 -translate-y-1/2 place-items-center rounded-lg text-ink-400 hover:text-ink-700 dark:hover:text-ink-200"
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                      >
                        {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    )}
                  />
                </div>
              </>
            ) : (
              <div>
                <label className="label" htmlFor="login-email">Email address</label>
                <IconInput
                  id="login-email"
                  icon={Mail}
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  autoComplete="email"
                  autoFocus
                  required
                  placeholder="you@example.edu.np"
                />
              </div>
            )}

            <button type="submit" className="btn-primary h-12 w-full text-[15px]" disabled={busy}>
              {busy ? <Spinner className="h-4 w-4" /> : null}
              {mode === 'signin' ? 'Sign in' : 'Send reset link'}
              {!busy && <ArrowRight />}
            </button>

            {mode !== 'signin' && (
              <button
                type="button"
                className="mx-auto flex items-center gap-1.5 text-sm font-medium text-ink-500 hover:text-ink-800 dark:hover:text-ink-200"
                onClick={() => { setMode('signin'); setError(null); }}
              >
                <ArrowLeft className="h-4 w-4" /> Back to sign in
              </button>
            )}
          </form>

          <p className="mt-12 text-center text-xs text-ink-400">
            Trouble signing in? Contact the college office
            {branding && branding.email && <> at <a className="link" href={`mailto:${branding.email}`}>{branding.email}</a></>}.
          </p>
        </div>
      </div>
    </div>
  );
}
