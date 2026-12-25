import React from 'react';
import { Sparkles } from 'lucide-react';

export function ScorecardTab({ scorecard, inningsSummaries = [] }) {
  if (!scorecard || !scorecard.inningsData || scorecard.inningsData.length === 0) {
    return (
      <div className="stadium-card rounded-2xl p-8 text-center text-sm text-slate-400">
        Scorecard details will appear as soon as the first ball is bowled.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* G2: AI Innings Summaries (3 Highlights) */}
      {inningsSummaries.length > 0 && (
        <section className="stadium-card rounded-2xl p-4 border-emerald-500/25" aria-label="AI Innings Highlights">
          <div className="flex items-center gap-2 mb-3">
            <Sparkles className="h-4 w-4 text-emerald-400" aria-hidden="true" />
            <h2 className="font-display text-sm font-bold text-white sm:text-base">
              AI Innings Summary · 3 Highlights
            </h2>
          </div>
          <div className="space-y-3">
            {[...inningsSummaries].reverse().slice(0, 2).map((sum, idx) => (
              <article
                key={`${sum.cycle}-${sum.innings}-${idx}`}
                className="rounded-xl border border-slate-800 bg-stadium-950/60 p-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs mb-2">
                  <span className="font-semibold text-emerald-300">
                    Innings {sum.innings} · {sum.battingTeam} ({sum.totalRuns}/{sum.wickets}, {sum.overs} ov)
                  </span>
                  <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] font-mono text-slate-400">
                    {sum.source || 'grounded'}
                  </span>
                </div>
                <ul className="space-y-1.5 text-xs text-slate-200 list-disc list-inside">
                  {(sum.highlights || []).map((h, i) => (
                    <li key={i} className="leading-relaxed">{h}</li>
                  ))}
                </ul>
              </article>
            ))}
          </div>
        </section>
      )}

      {/* Full Batting & Bowling Tables per Innings */}
      {scorecard.inningsData.map((inn) => (
        <section key={inn.innings} className="stadium-card rounded-2xl overflow-hidden" aria-label={`${inn.battingTeam} innings scorecard`}>
          <div className="flex items-center justify-between border-b border-slate-800 bg-stadium-850/70 px-4 py-3">
            <div>
              <h3 className="font-display text-sm font-bold text-white sm:text-base">
                {inn.battingTeam} <span className="text-slate-400 font-normal">({inn.innings === 1 ? '1st' : '2nd'} Innings)</span>
              </h3>
              <p className="text-[11px] text-slate-400">Extras: {inn.extras.total} (WD {inn.extras.wides}, NB {inn.extras.noBalls}, B {inn.extras.byes}, LB {inn.extras.legByes})</p>
            </div>
            <div className="text-right font-mono tabular-nums">
              <div className="text-lg font-bold text-emerald-300">{inn.runs}/{inn.wickets}</div>
              <div className="text-[11px] text-slate-400">{inn.overs} ov · RR {inn.runRate.toFixed(2)}</div>
            </div>
          </div>

          {/* Batting Card */}
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-800/80 text-[10px] uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-4 py-2 font-semibold">Batter</th>
                  <th className="px-2 py-2 text-right font-semibold">R</th>
                  <th className="px-2 py-2 text-right font-semibold">B</th>
                  <th className="px-2 py-2 text-right font-semibold">4s</th>
                  <th className="px-2 py-2 text-right font-semibold">6s</th>
                  <th className="px-4 py-2 text-right font-semibold">SR</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60 tabular-nums">
                {inn.battingCard.map((b) => (
                  <tr key={b.name} className={b.atCrease ? 'bg-emerald-500/5' : ''}>
                    <td className="px-4 py-2.5">
                      <div className="font-semibold text-slate-100">
                        {b.name}
                        {b.onStrike && <span className="ml-1 text-emerald-400">*</span>}
                      </div>
                      <div className="text-[10px] text-slate-500">{b.dismissal}</div>
                    </td>
                    <td className="px-2 py-2.5 text-right font-mono font-bold text-white">{b.runs}</td>
                    <td className="px-2 py-2.5 text-right font-mono text-slate-300">{b.balls}</td>
                    <td className="px-2 py-2.5 text-right font-mono text-emerald-300">{b.fours}</td>
                    <td className="px-2 py-2.5 text-right font-mono text-amber-300">{b.sixes}</td>
                    <td className="px-4 py-2.5 text-right font-mono text-slate-400">{b.strikeRate.toFixed(1)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Fall of Wickets */}
          {inn.fallOfWickets.length > 0 && (
            <div className="border-t border-slate-800/80 bg-stadium-950/40 px-4 py-2.5 text-[11px] text-slate-400">
              <span className="font-semibold text-slate-300 mr-1.5">Fall of wickets:</span>
              {inn.fallOfWickets.map((f, i) => (
                <span key={f.wicketNumber} className="font-mono">
                  {f.wicketNumber}-{f.score} ({f.batter}, {f.over}){i < inn.fallOfWickets.length - 1 ? ', ' : ''}
                </span>
              ))}
            </div>
          )}

          {/* Bowling Card */}
          <div className="overflow-x-auto border-t border-slate-800/80">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-800/80 text-[10px] uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-4 py-2 font-semibold">Bowler</th>
                  <th className="px-2 py-2 text-right font-semibold">O</th>
                  <th className="px-2 py-2 text-right font-semibold">M</th>
                  <th className="px-2 py-2 text-right font-semibold">R</th>
                  <th className="px-2 py-2 text-right font-semibold">W</th>
                  <th className="px-4 py-2 text-right font-semibold">Econ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60 tabular-nums">
                {inn.bowlingCard.map((bw) => (
                  <tr key={bw.name}>
                    <td className="px-4 py-2 font-medium text-slate-200">{bw.name}</td>
                    <td className="px-2 py-2 text-right font-mono text-slate-300">{bw.overs}</td>
                    <td className="px-2 py-2 text-right font-mono text-slate-400">{bw.maidens}</td>
                    <td className="px-2 py-2 text-right font-mono text-slate-300">{bw.runs}</td>
                    <td className="px-2 py-2 text-right font-mono font-bold text-rose-300">{bw.wickets}</td>
                    <td className="px-4 py-2 text-right font-mono text-slate-400">{bw.economy.toFixed(2)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ))}
    </div>
  );
}
