import { useState } from 'react';
import { useNavigate, useLocation, Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { Field, Input, Spinner, useToast } from '../components/ui';
import api from '../lib/api';
import { initials } from '../lib/format';

export default function Login() {
  const { signIn, branding } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const toast = useToast();

  const [mode, setMode] = useState('signin');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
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
        const to = (location.state && location.state.from) || '/';
        navigate(to, { replace: true });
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

  return (
    <div className="grid min-h-full lg:grid-cols-2">
      {/* Brand panel. Hidden on phones, where it would just push the form down. */}
      <div className="relative hidden flex-col justify-between bg-gradient-to-br from-[#123C96] via-[#082459] to-[#010817] p-10 lg:flex">
        <div
          className="pointer-events-none absolute inset-0 opacity-30"
          style={{
            backgroundImage:
              'radial-gradient(circle at 20% 20%, rgba(53,181,220,.35), transparent 45%), radial-gradient(circle at 80% 70%, rgba(11,88,224,.35), transparent 45%)',
          }}
          aria-hidden
        />
        <div className="relative">
          {branding && branding.logoUrl && !logoBroken ? (
            <img
              src={branding.logoUrl}
              alt={name}
              onError={() => setLogoBroken(true)}
              className="h-9 w-auto max-w-[220px] object-contain object-left"
            />
          ) : (
            <span className="text-lg font-semibold text-white">{name}</span>
          )}
        </div>

        <div className="relative max-w-md">
          <h1 className="text-3xl font-semibold leading-tight text-white">
            One platform for the entire institution.
          </h1>
          <p className="mt-3 text-sm leading-relaxed text-white/70">
            Admissions, academics, attendance, coursework, examinations, results,
            finance, payroll and the library — for students, faculty, parents and
            administration, in a single place.
          </p>
          <ul className="mt-6 grid grid-cols-2 gap-x-4 gap-y-2 text-[13px] text-white/60">
            {['Student portal', 'Faculty portal', 'Parent portal', 'Administration',
              'Online examinations', 'Fees & payroll', 'Library', 'Reports & analytics'].map((f) => (
                <li key={f} className="flex items-center gap-2">
                  <span className="h-1 w-1 rounded-full bg-cyanstar-500" aria-hidden />
                  {f}
                </li>
            ))}
          </ul>
        </div>

        <p className="relative text-xs text-white/40">
          Powered by Astra Cloud
          {branding && branding.website && (
            <> · <a href={branding.website} className="hover:text-white/70">{branding.website.replace(/^https?:\/\//, '')}</a></>
          )}
        </p>
      </div>

      {/* Form */}
      <div className="flex items-center justify-center px-5 py-10 sm:px-10">
        <div className="w-full max-w-sm">
          <div className="mb-8 lg:hidden">
            {branding && branding.logoUrl && !logoBroken ? (
              <img src={branding.logoUrl} alt={name} onError={() => setLogoBroken(true)} className="h-9 w-auto" />
            ) : (
              <span className="grid h-10 w-10 place-items-center rounded-xl bg-brand-600 font-bold text-white">
                {initials(name)}
              </span>
            )}
          </div>

          <h2 className="text-xl font-semibold tracking-tight text-ink-900 dark:text-white">
            {mode === 'signin' ? 'Sign in' : 'Reset your password'}
          </h2>
          <p className="mt-1 text-sm text-ink-500">
            {mode === 'signin'
              ? `Use the account issued to you by ${name}.`
              : 'We will email you a link to choose a new password.'}
          </p>

          <form onSubmit={submit} className="mt-6 space-y-4">
            {error && (
              <div role="alert" className="rounded-lg border border-red-500/40 bg-red-50 px-3 py-2 text-sm text-red-800 dark:bg-red-950/50 dark:text-red-200">
                {error}
              </div>
            )}

            {mode === 'signin' ? (
              <>
                <Field label="Username or email">
                  <Input
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    autoComplete="username"
                    autoFocus
                    required
                    placeholder="e.g. sabina01"
                  />
                </Field>
                <Field label="Password">
                  <Input
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    autoComplete="current-password"
                    required
                    placeholder="••••••••"
                  />
                </Field>
              </>
            ) : (
              <Field label="Email address">
                <Input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  autoComplete="email"
                  autoFocus
                  required
                  placeholder="you@example.edu.np"
                />
              </Field>
            )}

            <button type="submit" className="btn-primary w-full" disabled={busy}>
              {busy && <Spinner className="h-4 w-4" />}
              {mode === 'signin' ? 'Sign in' : 'Send reset link'}
            </button>

            <button
              type="button"
              className="w-full text-center text-xs text-ink-500 hover:text-ink-700 dark:hover:text-ink-300"
              onClick={() => { setMode(mode === 'signin' ? 'forgot' : 'signin'); setError(null); }}
            >
              {mode === 'signin' ? 'Forgotten your password?' : 'Back to sign in'}
            </button>
          </form>

          <p className="mt-10 text-center text-[11px] text-ink-400">
            Having trouble? Contact the college office
            {branding && branding.email && <> at <a className="link" href={`mailto:${branding.email}`}>{branding.email}</a></>}.
          </p>
        </div>
      </div>
    </div>
  );
}
