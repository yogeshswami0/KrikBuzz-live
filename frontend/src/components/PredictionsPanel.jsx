import React, { useState, useEffect } from 'react';
import { Trophy, Lock, CheckCircle2, Sparkles, Clock } from 'lucide-react';
import { apiRequest } from '../lib/api';

const BUCKETS = [
  { id: '0-5', label: '0–5 runs', hint: 'Tight over' },
  { id: '6-10', label: '6–10 runs', hint: 'Balanced' },
  { id: '11+', label: '11+ runs', hint: 'Big over' },
];

export function PredictionsPanel({
  matchId,
  scorecard,
  user,
  myPredictions,
  leaderboard,
  onPredictionSubmitted,
  onRequireAuth,
  onToast,
}) {
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [lbScope, setLbScope] = useState('match'); // 'match' | 'global'
  const [globalLb, setGlobalLb] = useState([]);

  useEffect(() => {
    if (lbScope !== 'global') return;
    apiRequest('/api/leaderboard?limit=20')
      .then((res) => setGlobalLb(res.leaderboard || []))
      .catch(() => {});
  }, [lbScope, leaderboard]);

  const activeLb = lbScope === 'global' ? globalLb : leaderboard;

  const targetOver = scorecard?.nextPredictionOver || null;
  const cycle = scorecard?.cycle || 1;

  const existingForTarget = targetOver
    ? myPredictions.find(
        (p) =>
          Number(p.cycle || 1) === cycle &&
          Number(p.innings) === targetOver.innings &&
          Number(p.over) === targetOver.over
      )
    : null;

  const handlePredict = async (bucket) => {
    if (!user) {
      onRequireAuth();
      return;
    }
    if (!targetOver) return;
    setError('');
    setSubmitting(true);
    try {
      const res = await apiRequest(`/api/matches/${encodeURIComponent(matchId)}/predictions`, {
        method: 'POST',
        body: { innings: targetOver.innings, over: targetOver.over, bucket },
      });
      onPredictionSubmitted?.(res.prediction);
      onToast?.({
        type: 'success',
        title: 'Prediction locked in!',
        message: `Picked ${bucket} runs for Innings ${targetOver.innings}, Over ${targetOver.over}.`,
      });
    } catch (err) {
      setError(err.message);
      onToast?.({ type: 'error', title: 'Could not predict', message: err.message });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Next-Over Prediction Card */}
      <section className="stadium-card rounded-2xl p-4" aria-label="Next over prediction">
        <div className="flex items-start justify-between gap-2 mb-3">
          <div>
            <h2 className="font-display text-sm font-bold text-white flex items-center gap-1.5 sm:text-base">
              <Sparkles className="h-4 w-4 text-amber-400" aria-hidden="true" />
              Predict the Next Over
            </h2>
            <p className="text-[11px] text-slate-400 mt-0.5">
              Exact bucket: <strong className="text-emerald-300">+10 pts</strong> · Adjacent: <strong className="text-amber-300">+3 pts</strong>
            </p>
          </div>
          {targetOver && (
            <span className="shrink-0 rounded-lg border border-slate-700 bg-stadium-950 px-2 py-1 font-mono text-[11px] font-semibold text-slate-200 tabular-nums">
              Inn {targetOver.innings} · Ov {targetOver.over}
            </span>
          )}
        </div>

        {!targetOver ? (
          <div className="rounded-xl border border-slate-800 bg-stadium-950/60 p-3 text-center text-xs text-slate-400 flex items-center justify-center gap-1.5">
            <Lock className="h-3.5 w-3.5" aria-hidden="true" />
            All overs in this cycle are underway or complete. Next window opens soon!
          </div>
        ) : existingForTarget ? (
          <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/10 p-3 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs text-emerald-200">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" aria-hidden="true" />
              <span>
                You picked <strong className="font-mono text-white">{existingForTarget.bucket}</strong> for Ov {existingForTarget.over}.
              </span>
            </div>
            <span className="text-[10px] font-semibold uppercase text-emerald-300">
              {existingForTarget.scored ? `+${existingForTarget.points} pts` : 'Pending'}
            </span>
          </div>
        ) : (
          <div className="grid grid-cols-3 gap-2" role="group" aria-label="Runs bucket choices">
            {BUCKETS.map((b) => (
              <button
                key={b.id}
                type="button"
                disabled={submitting}
                onClick={() => handlePredict(b.id)}
                className="flex flex-col items-center justify-center rounded-xl border border-slate-700/80 bg-stadium-950/80 px-2 py-3 text-center transition hover:border-emerald-400 hover:bg-emerald-500/10 disabled:opacity-50"
              >
                <span className="font-mono text-sm font-bold text-white tabular-nums">{b.id}</span>
                <span className="mt-0.5 text-[10px] text-slate-400">{b.hint}</span>
              </button>
            ))}
          </div>
        )}

        {!user && (
          <button
            type="button"
            onClick={onRequireAuth}
            className="mt-2.5 w-full rounded-lg border border-emerald-500/30 bg-emerald-500/10 py-1.5 text-xs font-medium text-emerald-300 hover:bg-emerald-500/20 transition"
          >
            Sign in as a fan to submit predictions &amp; join leaderboard
          </button>
        )}

        {error && (
          <p className="mt-2 rounded-lg border border-rose-500/35 bg-rose-500/10 px-2.5 py-1.5 text-xs text-rose-200" role="alert">
            {error}
          </p>
        )}

        {/* Recent personal predictions */}
        {user && myPredictions.length > 0 && (
          <div className="mt-3 border-t border-slate-800/80 pt-2.5">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 mb-1.5">Your Recent Picks</p>
            <div className="space-y-1 max-h-32 overflow-y-auto scrollbar-thin">
              {myPredictions.slice(0, 5).map((p) => (
                <div key={p.id || `${p.cycle}-${p.innings}-${p.over}`} className="flex items-center justify-between rounded-lg bg-stadium-950/60 px-2.5 py-1.5 text-[11px]">
                  <span className="text-slate-300 font-mono tabular-nums">
                    I{p.innings}·O{p.over} → <strong className="text-white">{p.bucket}</strong>
                  </span>
                  {p.scored ? (
                    <span
                      className={`font-mono font-bold tabular-nums ${
                        p.points === 10 ? 'text-emerald-400' : p.points === 3 ? 'text-amber-300' : 'text-slate-500'
                      }`}
                    >
                      actual {p.actualRuns} ({p.actualBucket}) · +{p.points}
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-slate-400">
                      <Clock className="h-3 w-3" aria-hidden="true" /> live
                    </span>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Live Leaderboard */}
      <section className="stadium-card rounded-2xl p-4" aria-label="Prediction leaderboard">
        <div className="flex items-center justify-between gap-2 mb-3">
          <h2 className="font-display text-sm font-bold text-white flex items-center gap-1.5 sm:text-base">
            <Trophy className="h-4 w-4 text-amber-400" aria-hidden="true" />
            Leaderboard
          </h2>
          <div className="inline-flex rounded-lg border border-slate-800 bg-stadium-950 p-0.5 text-[10px] font-semibold">
            <button
              type="button"
              onClick={() => setLbScope('match')}
              className={`rounded px-2 py-0.5 transition ${lbScope === 'match' ? 'bg-emerald-500 text-slate-950' : 'text-slate-400 hover:text-white'}`}
            >
              Match
            </button>
            <button
              type="button"
              onClick={() => setLbScope('global')}
              className={`rounded px-2 py-0.5 transition ${lbScope === 'global' ? 'bg-emerald-500 text-slate-950' : 'text-slate-400 hover:text-white'}`}
            >
              Global
            </button>
          </div>
        </div>

        {activeLb.length === 0 ? (
          <p className="py-6 text-center text-xs text-slate-500">
            No predictions yet — be the first to predict the next over!
          </p>
        ) : (
          <ol className="space-y-1.5 max-h-72 overflow-y-auto pr-1 scrollbar-thin">
            {activeLb.slice(0, 15).map((entry) => {
              const isMe = user && String(entry.userId) === String(user.id);
              return (
                <li
                  key={entry.userId}
                  className={`flex items-center justify-between rounded-xl border px-3 py-2 text-xs ${
                    isMe
                      ? 'border-emerald-500/45 bg-emerald-500/10'
                      : 'border-slate-800/80 bg-stadium-950/60'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md font-mono text-[11px] font-bold ${
                        entry.rank === 1
                          ? 'bg-amber-400 text-slate-950'
                          : entry.rank === 2
                            ? 'bg-slate-300 text-slate-950'
                            : entry.rank === 3
                              ? 'bg-amber-700 text-white'
                              : 'bg-slate-800 text-slate-400'
                      }`}
                    >
                      {entry.rank}
                    </span>
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-slate-100">
                        {entry.name} {isMe && <span className="text-[10px] text-emerald-300">(You)</span>}
                      </p>
                      <p className="text-[10px] text-slate-400 font-mono tabular-nums">
                        {entry.exactHits} exact · {entry.closeHits} close · {entry.totalPredictions} picks
                      </p>
                    </div>
                  </div>
                  <div className="text-right font-mono tabular-nums shrink-0 pl-2">
                    <span className="text-sm font-bold text-emerald-300">{entry.points}</span>
                    <span className="ml-1 text-[10px] text-slate-500">pts</span>
                  </div>
                </li>
              );
            })}
          </ol>
        )}
      </section>
    </div>
  );
}
