import React, { useState, useEffect } from 'react';
import { X, ShieldCheck, Loader2, User as UserIcon, KeyRound } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

export function AuthModal({ open, onClose, onSuccess }) {
  const { login, signup } = useAuth();
  const [mode, setMode] = useState('login'); // 'login' | 'signup'
  const [selectedRole, setSelectedRole] = useState('fan'); // 'fan' | 'admin'
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [adminCode, setAdminCode] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    const onKey = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const isAdminMode = selectedRole === 'admin';

  const handleRoleSwitch = (role) => {
    setSelectedRole(role);
    setError('');
    if (role === 'fan') {
      setAdminCode('');
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      let user;
      if (mode === 'login') {
        user = await login(email, password);
        if (isAdminMode && user.role !== 'admin') {
          setError('Signed in as a Fan account. Use an Admin account to access simulator controls.');
        }
      } else {
        if (isAdminMode && !adminCode.trim()) {
          setError('Admin invite code is required to register as an Admin.');
          setSubmitting(false);
          return;
        }
        user = await signup(name, email, password, isAdminMode ? adminCode.trim() : '');
      }
      onSuccess?.(user);
      onClose();
      setName('');
      setEmail('');
      setPassword('');
      setAdminCode('');
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
      onClick={onClose}
    >
      <div
        className="stadium-card w-full max-w-md rounded-2xl p-6 relative animate-ball-pop"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close sign in dialog"
          className="absolute right-4 top-4 rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
        >
          <X className="h-5 w-5" aria-hidden="true" />
        </button>

        <h2 id="auth-modal-title" className="font-display text-xl font-bold text-white">
          {mode === 'login' ? 'Sign in to Krikbuzz Live' : 'Create your account'}
        </h2>
        <p className="mt-1 text-xs text-slate-400">
          {isAdminMode
            ? 'Admin access is verified server-side for simulator & moderation controls.'
            : 'Predict overs, climb the leaderboard, and join live fan chat.'}
        </p>

        {/* Login / Sign up toggle */}
        <div className="mt-4 grid grid-cols-2 rounded-xl bg-stadium-950 p-1 border border-slate-800" role="tablist" aria-label="Authentication mode">
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'login'}
            onClick={() => { setMode('login'); setError(''); }}
            className={`rounded-lg py-1.5 text-xs font-semibold transition ${
              mode === 'login' ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-white'
            }`}
          >
            Log in
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'signup'}
            onClick={() => { setMode('signup'); setError(''); }}
            className={`rounded-lg py-1.5 text-xs font-semibold transition ${
              mode === 'signup' ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-white'
            }`}
          >
            Sign up
          </button>
        </div>

        {/* Fan / Admin Role Selector */}
        <div className="mt-3">
          <span className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-1.5">
            {mode === 'login' ? 'Sign in as' : 'Register as'}
          </span>
          <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Account role">
            <button
              type="button"
              role="radio"
              aria-checked={!isAdminMode}
              onClick={() => handleRoleSwitch('fan')}
              className={`flex items-center justify-center gap-2 rounded-xl border py-2.5 text-xs font-bold transition ${
                !isAdminMode
                  ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-300 shadow-sm'
                  : 'border-slate-800 bg-stadium-950/70 text-slate-400 hover:border-slate-700 hover:text-slate-200'
              }`}
            >
              <UserIcon className="h-4 w-4" aria-hidden="true" />
              Fan
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={isAdminMode}
              onClick={() => handleRoleSwitch('admin')}
              className={`flex items-center justify-center gap-2 rounded-xl border py-2.5 text-xs font-bold transition ${
                isAdminMode
                  ? 'border-amber-500/60 bg-amber-500/15 text-amber-300 shadow-sm'
                  : 'border-slate-800 bg-stadium-950/70 text-slate-400 hover:border-slate-700 hover:text-slate-200'
              }`}
            >
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              Admin
            </button>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-3">
          {mode === 'signup' && (
            <div>
              <label htmlFor="auth-name" className="block text-xs font-medium text-slate-300 mb-1">Full name</label>
              <input
                id="auth-name"
                type="text"
                required
                minLength={2}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={isAdminMode ? 'Match Operator' : 'Virat Fan'}
                className="w-full rounded-xl border border-slate-700 bg-stadium-950 px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
              />
            </div>
          )}

          <div>
            <label htmlFor="auth-email" className="block text-xs font-medium text-slate-300 mb-1">Email</label>
            <input
              id="auth-email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder={isAdminMode ? 'admin@krikbuzz.live' : 'fan@example.com'}
              className="w-full rounded-xl border border-slate-700 bg-stadium-950 px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="auth-password" className="block text-xs font-medium text-slate-300 mb-1">Password</label>
            <input
              id="auth-password"
              type="password"
              required
              minLength={6}
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Minimum 6 characters"
              className="w-full rounded-xl border border-slate-700 bg-stadium-950 px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
            />
          </div>

          {/* Server-verified Admin Invite Code required on Admin Sign up */}
          {mode === 'signup' && isAdminMode && (
            <div>
              <label htmlFor="auth-admin-code" className="flex items-center gap-1.5 text-xs font-medium text-amber-300 mb-1">
                <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
                Admin invite code
              </label>
              <input
                id="auth-admin-code"
                type="password"
                required
                value={adminCode}
                onChange={(e) => setAdminCode(e.target.value)}
                placeholder="Enter server ADMIN_INVITE_CODE"
                className="w-full rounded-xl border border-amber-500/40 bg-stadium-950 px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-amber-400 focus:outline-none"
              />
              <p className="mt-1 text-[10px] text-slate-400">
                Verified on the server so regular fans cannot self-assign admin privileges.
              </p>
            </div>
          )}

          {error && (
            <p className="rounded-lg border border-rose-500/40 bg-rose-500/15 px-3 py-2 text-xs text-rose-200" role="alert">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={submitting}
            className={`flex w-full items-center justify-center gap-2 rounded-xl py-2.5 text-sm font-bold text-slate-950 transition disabled:opacity-50 ${
              isAdminMode ? 'bg-amber-500 hover:bg-amber-400' : 'bg-emerald-500 hover:bg-emerald-400'
            }`}
          >
            {submitting && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
            {mode === 'login'
              ? isAdminMode ? 'Log in as Admin' : 'Log in as Fan'
              : isAdminMode ? 'Create Admin Account' : 'Create Fan Account'}
          </button>
        </form>

        {/* Demo admin credentials hint when on Admin Login */}
        {mode === 'login' && isAdminMode && (
          <div className="mt-4 rounded-xl border border-amber-500/25 bg-amber-950/15 p-2.5 text-[11px] text-slate-300">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1 font-semibold text-amber-300">
                <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                Seeded Demo Admin
              </span>
              <button
                type="button"
                onClick={() => {
                  setEmail('admin@krikbuzz.live');
                  setPassword('Admin@123');
                }}
                className="rounded bg-amber-500/20 px-2 py-0.5 text-[10px] font-semibold text-amber-200 hover:bg-amber-500/30"
              >
                Fill
              </button>
            </div>
            <p className="mt-1 font-mono text-[10px] text-slate-400">admin@krikbuzz.live / Admin@123</p>
          </div>
        )}
      </div>
    </div>
  );
}
