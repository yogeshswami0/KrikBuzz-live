import React, { useMemo, useState } from 'react';
import { Sparkles, Filter } from 'lucide-react';
import { getBallChipClass } from './Scoreboard';

const FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'boundaries', label: '4s & 6s' },
  { id: 'wickets', label: 'Wickets' },
  { id: 'extras', label: 'Extras' },
];

export function BallFeed({ balls, loading }) {
  const [filter, setFilter] = useState('all');

  const ordered = useMemo(() => {
    const rev = [...balls].reverse();
    return rev.filter((b) => {
      if (filter === 'boundaries') return b.isFour || b.isSix;
      if (filter === 'wickets') return b.isWicket;
      if (filter === 'extras') return Boolean(b.extras?.type);
      return true;
    });
  }, [balls, filter]);

  return (
    <section className="stadium-card rounded-2xl p-4" aria-label="Ball-by-ball commentary feed">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-800/80">
        <div className="flex items-center gap-2">
          <h2 className="font-display text-sm font-bold text-white sm:text-base">Ball-by-Ball Feed</h2>
          <span className="rounded-full bg-slate-800 px-2 py-0.5 font-mono text-[11px] text-slate-300 tabular-nums">
            {balls.length}
          </span>
        </div>

        <div className="flex items-center gap-1 overflow-x-auto" role="group" aria-label="Filter deliveries">
          <Filter className="h-3.5 w-3.5 text-slate-500 mr-0.5 hidden sm:block" aria-hidden="true" />
          {FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setFilter(f.id)}
              aria-pressed={filter === f.id}
              className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold transition ${
                filter === f.id
                  ? 'bg-emerald-500 text-slate-950'
                  : 'bg-stadium-950/70 text-slate-400 hover:text-slate-200 border border-slate-800'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <div className="space-y-2.5 pt-3" aria-busy="true">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-16 rounded-xl bg-slate-800/60 animate-pulse" />
          ))}
        </div>
      ) : ordered.length === 0 ? (
        <div className="py-10 text-center text-sm text-slate-400">
          {balls.length === 0
            ? 'Waiting for the first delivery to be bowled...'
            : `No deliveries match the "${filter}" filter yet.`}
        </div>
      ) : (
        <ul className="mt-3 max-h-[520px] space-y-2 overflow-y-auto pr-1 scrollbar-thin" role="list">
          {ordered.slice(0, 60).map((ball, idx) => {
            const isOverBoundary = ball.isLegal && ball.ballInOver === 6;
            return (
              <li
                key={`${ball.matchId}-${ball.seq}`}
                className={`rounded-xl border px-3 py-2.5 transition ${
                  idx === 0 && filter === 'all' ? 'animate-ball-pop' : ''
                } ${
                  ball.isWicket
                    ? 'border-rose-500/40 bg-rose-950/25'
                    : ball.isSix
                      ? 'border-amber-500/35 bg-amber-950/20'
                      : ball.isFour
                        ? 'border-emerald-500/30 bg-emerald-950/20'
                        : 'border-slate-800/80 bg-stadium-950/55'
                }`}
              >
                <div className="flex items-start gap-3">
                  <div className="flex flex-col items-center gap-1 shrink-0 pt-0.5">
                    <span className={`inline-flex h-8 w-8 items-center justify-center rounded-lg font-mono text-xs font-bold ${getBallChipClass(ball)}`}>
                      {ball.label}
                    </span>
                    <span className="font-mono text-[10px] text-slate-500 tabular-nums">{ball.ballNumber}</span>
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center justify-between gap-1 text-[11px] text-slate-400">
                      <span>
                        <strong className="text-slate-200">{ball.bowler}</strong> to{' '}
                        <strong className="text-slate-200">{ball.batter}</strong>
                      </span>
                      <span className="flex items-center gap-1.5 font-mono text-[10px] text-slate-500 tabular-nums">
                        {ball.replayed && (
                          <span className="rounded bg-amber-500/15 px-1 text-amber-300 font-sans font-semibold">
                            replayed
                          </span>
                        )}
                        {isOverBoundary && (
                          <span className="rounded bg-slate-800 px-1 text-slate-300 font-sans font-semibold">
                            END OF OV {ball.over}
                          </span>
                        )}
                        <span>#{ball.seq}</span>
                      </span>
                    </div>

                    <p className="mt-1 text-xs leading-relaxed text-slate-200 sm:text-[13px]">
                      {ball.commentary ? (
                        <span className="inline-flex items-start gap-1.5">
                          <Sparkles className="mt-0.5 h-3 w-3 shrink-0 text-emerald-400" aria-label="AI commentary" />
                          <span>{ball.commentary}</span>
                        </span>
                      ) : (
                        <span className="text-slate-400 italic">Generating grounded AI commentary...</span>
                      )}
                    </p>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
