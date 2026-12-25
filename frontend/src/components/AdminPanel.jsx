import React, { useState } from 'react';
import { ShieldCheck, Play, Pause, RotateCcw, FastForward } from 'lucide-react';
import { apiRequest } from '../lib/api';

const QUICK_OUTCOMES = [
  { code: '0', label: '0', cls: 'hover:border-slate-400' },
  { code: '1', label: '1', cls: 'hover:border-slate-300' },
  { code: '4', label: '4', cls: 'border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/20' },
  { code: '6', label: '6', cls: 'border-amber-500/40 text-amber-300 hover:bg-amber-500/20' },
  { code: 'W', label: 'W', cls: 'border-rose-500/50 text-rose-300 hover:bg-rose-500/20' },
  { code: 'WD', label: 'WD', cls: 'border-indigo-500/40 text-indigo-300 hover:bg-indigo-500/20' },
  { code: 'NB', label: 'NB', cls: 'border-indigo-500/40 text-indigo-300 hover:bg-indigo-500/20' },
];

export function AdminPanel({ match, onToast, onSimulated }) {
  const [busy, setBusy] = useState(false);

  if (!match) return null;

  const runAction = async (body, label) => {
    setBusy(true);
    try {
      const res = await apiRequest(`/api/matches/${encodeURIComponent(match.id)}/simulate`, {
        method: 'POST',
        body,
      });
      onSimulated?.(res);
      if (label) onToast?.({ type: 'success', title: 'Admin Simulator', message: label });
    } catch (err) {
      onToast?.({ type: 'error', title: 'Simulate failed', message: err.message });
    } finally {
      setBusy(false);
    }
  };

  return (
    <section
      className="stadium-card rounded-2xl border-amber-500/35 bg-gradient-to-r from-amber-950/20 via-stadium-900 to-stadium-900 p-3.5"
      aria-label="Admin simulator controls"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
        <div className="flex items-center gap-2 text-xs font-bold text-amber-300">
          <ShieldCheck className="h-4 w-4" aria-hidden="true" />
          <span>Admin Simulator Controls ({match.id})</span>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={busy}
            onClick={() => runAction({ action: match.isPaused ? 'resume' : 'pause' }, match.isPaused ? 'Simulator resumed' : 'Simulator paused')}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-stadium-950 px-2.5 py-1 text-[11px] font-semibold text-slate-200 hover:border-amber-400"
          >
            {match.isPaused ? <Play className="h-3 w-3 text-emerald-400" aria-hidden="true" /> : <Pause className="h-3 w-3 text-amber-400" aria-hidden="true" />}
            {match.isPaused ? 'Resume' : 'Pause'}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => runAction({ count: 6 }, 'Simulated 6 deliveries')}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-stadium-950 px-2.5 py-1 text-[11px] font-semibold text-slate-200 hover:border-emerald-400"
          >
            <FastForward className="h-3 w-3" aria-hidden="true" /> +6 balls
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => runAction({ action: 'reset' }, 'Started new match cycle')}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-stadium-950 px-2.5 py-1 text-[11px] font-semibold text-slate-200 hover:border-rose-400"
          >
            <RotateCcw className="h-3 w-3" aria-hidden="true" /> New Cycle
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 mr-1">Force Ball:</span>
        {QUICK_OUTCOMES.map((o) => (
          <button
            key={o.code}
            type="button"
            disabled={busy}
            onClick={() => runAction({ outcome: o.code })}
            className={`h-8 min-w-[36px] rounded-lg border border-slate-700 bg-stadium-950 px-2 font-mono text-xs font-bold text-slate-200 transition disabled:opacity-45 ${o.cls}`}
          >
            {o.label}
          </button>
        ))}
        <button
          type="button"
          disabled={busy}
          onClick={() => runAction({ count: 1 })}
          className="ml-auto h-8 rounded-lg bg-amber-500 px-3 text-xs font-bold text-slate-950 transition hover:bg-amber-400 disabled:opacity-45"
        >
          Random Ball
        </button>
      </div>
    </section>
  );
}
