import React, { useEffect, useState } from 'react';
import { X, Trophy, Target, CheckCircle2, User as UserIcon, Save, Loader2 } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { useAuth } from '../context/AuthContext';

export function ProfileModal({ open, onClose, onToast }) {
  const { user, updateProfileName } = useAuth();
  const [profileData, setProfileData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [nameInput, setNameInput] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open || !user) return;
    setNameInput(user.name || '');
    setError('');
    setLoading(true);
    apiRequest('/api/auth/profile')
      .then((res) => setProfileData(res))
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, [open, user]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open || !user) return null;

  const handleSaveName = async (e) => {
    e.preventDefault();
    const clean = nameInput.trim();
    if (clean.length < 2) return setError('Name must be at least 2 characters.');
    setSaving(true);
    setError('');
    try {
      await updateProfileName(clean);
      onToast?.({ type: 'success', title: 'Profile updated', message: `Display name changed to ${clean}.` });
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const stats = profileData?.stats || { rank: null, points: 0, accuracy: 0, exactHits: 0, closeHits: 0, totalPredictions: 0 };
  const history = profileData?.history || [];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="profile-modal-title"
      onClick={onClose}
    >
      <div
        className="stadium-card w-full max-w-lg max-h-[88vh] overflow-y-auto rounded-2xl p-5 relative animate-ball-pop scrollbar-thin"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close profile dialog"
          className="absolute right-4 top-4 rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
        >
          <X className="h-5 w-5" aria-hidden="true" />
        </button>

        <div className="flex items-center gap-3 mb-4">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-500/20 border border-emerald-500/35 text-emerald-300">
            <UserIcon className="h-6 w-6" aria-hidden="true" />
          </div>
          <div>
            <h2 id="profile-modal-title" className="font-display text-lg font-bold text-white">{user.name}</h2>
            <p className="text-xs text-slate-400">{user.email} · <span className="uppercase font-semibold text-emerald-300">{user.role}</span></p>
          </div>
        </div>

        {/* Edit display name */}
        <form onSubmit={handleSaveName} className="flex items-center gap-2 mb-4">
          <label htmlFor="profile-name" className="sr-only">Display name</label>
          <input
            id="profile-name"
            type="text"
            minLength={2}
            maxLength={80}
            value={nameInput}
            onChange={(e) => setNameInput(e.target.value)}
            className="flex-1 rounded-xl border border-slate-700 bg-stadium-950 px-3 py-2 text-xs text-white focus:border-emerald-500 focus:outline-none"
          />
          <button
            type="submit"
            disabled={saving || nameInput.trim() === user.name}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-3 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-45"
          >
            {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : <Save className="h-3.5 w-3.5" aria-hidden="true" />}
            Save
          </button>
        </form>

        {error && (
          <p className="mb-3 rounded-lg border border-rose-500/40 bg-rose-500/15 px-3 py-2 text-xs text-rose-200" role="alert">
            {error}
          </p>
        )}

        {/* Stats grid */}
        {loading ? (
          <div className="grid grid-cols-3 gap-2 mb-4 animate-pulse">
            {[1, 2, 3].map((i) => <div key={i} className="h-16 rounded-xl bg-slate-800/60" />)}
          </div>
        ) : (
          <div className="grid grid-cols-3 gap-2 mb-4">
            <div className="rounded-xl border border-slate-800 bg-stadium-950/60 p-3 text-center">
              <Trophy className="mx-auto h-4 w-4 text-amber-400 mb-1" aria-hidden="true" />
              <div className="font-mono text-lg font-bold text-white tabular-nums">{stats.rank ? `#${stats.rank}` : '—'}</div>
              <div className="text-[10px] text-slate-400">Global Rank</div>
            </div>
            <div className="rounded-xl border border-slate-800 bg-stadium-950/60 p-3 text-center">
              <Target className="mx-auto h-4 w-4 text-emerald-400 mb-1" aria-hidden="true" />
              <div className="font-mono text-lg font-bold text-emerald-300 tabular-nums">{stats.points}</div>
              <div className="text-[10px] text-slate-400">Total Points</div>
            </div>
            <div className="rounded-xl border border-slate-800 bg-stadium-950/60 p-3 text-center">
              <CheckCircle2 className="mx-auto h-4 w-4 text-sky-400 mb-1" aria-hidden="true" />
              <div className="font-mono text-lg font-bold text-white tabular-nums">{stats.accuracy}%</div>
              <div className="text-[10px] text-slate-400">Accuracy</div>
            </div>
          </div>
        )}

        {/* Prediction history */}
        <div>
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-2">
            Prediction History ({history.length})
          </h3>
          {history.length === 0 ? (
            <p className="rounded-xl border border-slate-800 bg-stadium-950/50 py-6 text-center text-xs text-slate-500">
              No predictions submitted yet. Predict the next over to earn points!
            </p>
          ) : (
            <div className="space-y-1.5 max-h-60 overflow-y-auto scrollbar-thin">
              {history.map((p) => (
                <div key={p.id || `${p.matchId}-${p.cycle}-${p.innings}-${p.over}`} className="flex items-center justify-between rounded-lg border border-slate-800 bg-stadium-950/60 px-3 py-2 text-xs">
                  <div className="font-mono tabular-nums text-slate-300">
                    <span className="text-slate-500 mr-1.5">{p.matchId}</span>
                    I{p.innings}·O{p.over} → <strong className="text-white">{p.bucket}</strong>
                  </div>
                  {p.scored ? (
                    <span className={`font-mono font-bold tabular-nums ${p.points === 10 ? 'text-emerald-400' : p.points === 3 ? 'text-amber-300' : 'text-slate-500'}`}>
                      {p.actualRuns} ({p.actualBucket}) · +{p.points}
                    </span>
                  ) : (
                    <span className="text-[10px] text-amber-300">Pending</span>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
