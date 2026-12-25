import React from 'react';
import { Flame, Target, Users, Zap, Radio } from 'lucide-react';

export function getBallChipClass(ball) {
  if (!ball) return 'ball-chip-dot';
  const label = String(ball.label || '').toUpperCase();
  if (ball.isWicket || label === 'W') return 'ball-chip-W';
  if (ball.isSix || label === '6') return 'ball-chip-6';
  if (ball.isFour || label === '4') return 'ball-chip-4';
  if (label === 'WD' || label === 'NB' || label.includes('B')) return 'ball-chip-extra';
  if (Number(ball.totalRuns) > 0) return 'ball-chip-run';
  return 'ball-chip-dot';
}

export function Scoreboard({ match, scorecard, lastBall, wsStatus, isCachedOffline, lastReplayInfo, onSimulateDrop }) {
  if (!match || !scorecard) {
    return (
      <section className="stadium-card rounded-2xl p-5 animate-pulse" aria-busy="true" aria-label="Loading scoreboard">
        <div className="h-4 w-40 rounded bg-slate-800 mb-3" />
        <div className="h-12 w-52 rounded bg-slate-800 mb-4" />
        <div className="grid grid-cols-3 gap-2">
          <div className="h-10 rounded bg-slate-800" />
          <div className="h-10 rounded bg-slate-800" />
          <div className="h-10 rounded bg-slate-800" />
        </div>
      </section>
    );
  }

  const isWicketFlash = lastBall?.isWicket;
  const isSixFlash = lastBall?.isSix;
  const isFourFlash = lastBall?.isFour;

  const recentBalls = scorecard.recentBalls || [];
  const inn1 = scorecard.inningsData?.[0];
  const inn2 = scorecard.inningsData?.[1];

  return (
    <section
      className={`stadium-card relative overflow-hidden rounded-2xl p-4 sm:p-5 transition-colors duration-300 ${
        isWicketFlash
          ? 'ring-2 ring-rose-500/60'
          : isSixFlash
            ? 'ring-2 ring-amber-400/60'
            : isFourFlash
              ? 'ring-2 ring-emerald-400/50'
              : ''
      }`}
      aria-label="Live Match Scoreboard"
    >
      {/* Subtle accent glow strip */}
      <div
        className={`pointer-events-none absolute inset-x-0 top-0 h-1 ${
          isWicketFlash
            ? 'bg-gradient-to-r from-rose-600 via-red-400 to-rose-600'
            : isSixFlash
              ? 'bg-gradient-to-r from-amber-500 via-yellow-300 to-amber-500'
              : 'bg-gradient-to-r from-emerald-500 via-teal-400 to-blue-500'
        }`}
        aria-hidden="true"
      />

      {/* Offline / Replayed banners */}
      {isCachedOffline && (
        <div className="mb-3 flex items-center justify-between rounded-xl border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-xs text-amber-200" role="status">
          <span>Offline mode — showing last cached scorecard snapshot.</span>
        </div>
      )}

      {wsStatus === 'simulated_drop' && (
        <div className="mb-3 flex items-center justify-between rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-200" role="status">
          <span>Network dropped intentionally. Reconnecting in a few seconds with <code className="font-mono">since={scorecard.lastSeq}</code> to replay missed balls...</span>
        </div>
      )}

      {lastReplayInfo && (
        <div className="mb-3 flex items-center gap-2 rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-3 py-1.5 text-xs text-emerald-200" role="status" aria-live="polite">
          <Zap className="h-3.5 w-3.5 shrink-0 text-emerald-400" aria-hidden="true" />
          <span>
            Caught up! Replayed <strong>{lastReplayInfo.replayed}</strong> missed ball{lastReplayInfo.replayed === 1 ? '' : 's'} in order (seq {lastReplayInfo.since + 1} → {lastReplayInfo.lastSeq}).
          </span>
        </div>
      )}

      {/* Match title + venue + format */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
        <div className="flex items-center gap-2 min-w-0">
          <span className="rounded-md bg-slate-800/90 px-2 py-0.5 font-semibold text-slate-200">
            {match.format}
          </span>
          <span className="truncate">{match.venue}</span>
        </div>
        <div className="flex items-center gap-2 font-mono tabular-nums">
          <span>Innings {scorecard.innings}/2</span>
          {match.cycle > 1 && <span className="text-slate-500">· Cycle #{match.cycle}</span>}
          {onSimulateDrop && (
            <button
              type="button"
              onClick={onSimulateDrop}
              className="md:hidden rounded border border-slate-700 bg-stadium-850 px-1.5 py-0.5 text-[10px] font-sans font-medium text-amber-300"
            >
              Test Replay
            </button>
          )}
        </div>
      </div>

      {/* Main Live Score Block */}
      <div className="mt-3 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <span className="text-sm font-semibold text-emerald-400 sm:text-base">
              {scorecard.battingTeam}
            </span>
            <span className="text-xs text-slate-500">vs {scorecard.bowlingShort}</span>
            {scorecard.isFreeHit && (
              <span className="rounded-full bg-amber-500/20 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-amber-300">
                Free Hit
              </span>
            )}
          </div>

          {/* Screen-reader live announcement for score updates */}
          <div className="mt-1 flex items-baseline gap-3" aria-live="polite" aria-atomic="true">
            <span className="font-display text-5xl font-bold tracking-tight text-white tabular-nums sm:text-6xl">
              {scorecard.runs}/{scorecard.wickets}
            </span>
            <div className="flex flex-col">
              <span className="font-mono text-lg font-semibold text-slate-200 tabular-nums sm:text-xl">
                ({scorecard.overs} <span className="text-xs text-slate-400">/ {scorecard.totalOvers}</span>)
              </span>
              <span className="text-xs font-mono text-emerald-300 tabular-nums">
                CRR {Number(scorecard.runRate || 0).toFixed(2)}
              </span>
            </div>
          </div>

          {/* Previous innings summary pill */}
          {inn1 && inn2 && (
            <p className="mt-1 text-xs text-slate-400 font-mono tabular-nums">
              {inn1.battingShort}: {inn1.runs}/{inn1.wickets} ({inn1.overs})
            </p>
          )}

          {/* Chase status or result */}
          {scorecard.resultText ? (
            <p className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-emerald-500/15 px-2.5 py-1 text-xs font-semibold text-emerald-300">
              <Radio className="h-3.5 w-3.5" aria-hidden="true" />
              {scorecard.resultText}
            </p>
          ) : scorecard.target !== null ? (
            <p className="mt-2 flex flex-wrap items-center gap-2 text-xs text-amber-200 sm:text-sm">
              <Target className="h-4 w-4 shrink-0 text-amber-400" aria-hidden="true" />
              <span>
                Need <strong className="font-mono tabular-nums text-white">{scorecard.runsNeeded}</strong> runs in{' '}
                <strong className="font-mono tabular-nums text-white">{scorecard.ballsRemaining}</strong> balls
              </span>
              <span className="font-mono text-xs text-slate-400 tabular-nums">
                (Target {scorecard.target} · RRR {Number(scorecard.requiredRunRate || 0).toFixed(2)})
              </span>
            </p>
          ) : null}
        </div>

        {/* Last Ball Event Badge */}
        {lastBall && (
          <div className="flex items-center gap-3 self-start rounded-xl border border-slate-700/70 bg-stadium-950/75 px-3.5 py-2.5 sm:self-end animate-ball-pop" key={lastBall.seq}>
            <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl font-mono text-base font-bold ${getBallChipClass(lastBall)}`}>
              {lastBall.label}
            </span>
            <div className="min-w-0 max-w-[230px]">
              <div className="flex items-center gap-1.5 text-[11px] font-mono text-slate-400">
                <span>Ball {lastBall.ballNumber}</span>
                <span>·</span>
                <span>seq #{lastBall.seq}</span>
              </div>
              <p className="truncate text-xs font-medium text-slate-200 sm:text-[13px]">
                {lastBall.commentary || `${lastBall.batter} vs ${lastBall.bowler}`}
              </p>
            </div>
          </div>
        )}
      </div>

      {/* Crease Batters / Bowler / Partnership */}
      <div className="mt-4 grid grid-cols-1 gap-2.5 border-t border-slate-800/80 pt-3.5 sm:grid-cols-3">
        <div className="rounded-xl bg-stadium-950/60 border border-slate-800/80 px-3 py-2">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">Striker *</p>
          <p className="mt-0.5 truncate text-sm font-semibold text-white">{scorecard.striker || '—'}</p>
        </div>
        <div className="rounded-xl bg-stadium-950/60 border border-slate-800/80 px-3 py-2">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">Non-Striker</p>
          <p className="mt-0.5 truncate text-sm font-medium text-slate-300">{scorecard.nonStriker || '—'}</p>
        </div>
        <div className="rounded-xl bg-stadium-950/60 border border-slate-800/80 px-3 py-2">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">Bowler</p>
          <p className="mt-0.5 truncate text-sm font-semibold text-sky-300">{scorecard.currentBowler || '—'}</p>
        </div>
      </div>

      {/* Recent 6 Balls Timeline + Partnership */}
      <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5" aria-label="Last 6 deliveries">
          <span className="mr-1 text-[11px] font-semibold uppercase tracking-wider text-slate-500">Recent</span>
          {recentBalls.length === 0 ? (
            <span className="text-xs text-slate-500">Waiting for first ball...</span>
          ) : (
            recentBalls.map((b) => (
              <span
                key={b.seq}
                title={`Ball ${b.ballNumber}`}
                className={`inline-flex h-7 min-w-[28px] items-center justify-center rounded-full px-1.5 font-mono text-[11px] font-bold ${getBallChipClass(b)}`}
              >
                {b.label}
              </span>
            ))
          )}
        </div>
        <div className="flex items-center gap-3 text-[11px] text-slate-400">
          {scorecard.partnership && (
            <span className="inline-flex items-center gap-1 font-mono tabular-nums">
              <Users className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
              P&apos;ship {scorecard.partnership.runs} ({scorecard.partnership.balls})
            </span>
          )}
          <span className="inline-flex items-center gap-1">
            <Flame className="h-3.5 w-3.5 text-amber-400" aria-hidden="true" />
            AI Live
          </span>
        </div>
      </div>
    </section>
  );
}
