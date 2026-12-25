import React, { useEffect, useState, useCallback } from 'react';
import { X, ShieldCheck, Activity, Database, Radio, Cpu, MessageSquare, AlertTriangle, RefreshCw } from 'lucide-react';
import { apiRequest } from '../lib/api';

export function AdminDashboardModal({ open, onClose }) {
  const [metrics, setMetrics] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const fetchMetrics = useCallback(async () => {
    setLoading(true);
    try {
      const data = await apiRequest('/api/admin/metrics');
      setMetrics(data);
      setError('');
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    fetchMetrics();
    const id = setInterval(fetchMetrics, 4000);
    const onKey = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      clearInterval(id);
      window.removeEventListener('keydown', onKey);
    };
  }, [open, fetchMetrics, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="admin-dash-title"
      onClick={onClose}
    >
      <div
        className="stadium-card w-full max-w-3xl max-h-[90vh] overflow-y-auto rounded-2xl p-5 relative animate-ball-pop scrollbar-thin"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-800">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-amber-400" aria-hidden="true" />
            <h2 id="admin-dash-title" className="font-display text-lg font-bold text-white">
              Admin System Telemetry
            </h2>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={fetchMetrics}
              aria-label="Refresh metrics"
              className="rounded-lg border border-slate-700 bg-stadium-950 p-1.5 text-slate-300 hover:border-emerald-400"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close admin dashboard"
              className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>
        </div>

        {error && (
          <p className="mt-3 rounded-lg border border-rose-500/40 bg-rose-500/15 px-3 py-2 text-xs text-rose-200" role="alert">
            {error}
          </p>
        )}

        {!metrics ? (
          <div className="py-12 text-center text-sm text-slate-400">Loading telemetry...</div>
        ) : (
          <div className="mt-4 space-y-4">
            {/* Key Metric Cards */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <div className="rounded-xl border border-slate-800 bg-stadium-950/70 p-3">
                <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase text-slate-400">
                  <Radio className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" /> WS Clients
                </div>
                <div className="mt-1 font-mono text-xl font-bold text-white tabular-nums">{metrics.websocket.connectedClients}</div>
                <div className="text-[10px] text-slate-500 font-mono">peak {metrics.websocket.peakConnections} · drops {metrics.websocket.droppedSlowClients}</div>
              </div>

              <div className="rounded-xl border border-slate-800 bg-stadium-950/70 p-3">
                <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase text-slate-400">
                  <Activity className="h-3.5 w-3.5 text-amber-400" aria-hidden="true" /> Simulator
                </div>
                <div className="mt-1 font-mono text-xl font-bold text-emerald-300 tabular-nums">#{metrics.simulator.demoLastSeq}</div>
                <div className="text-[10px] text-slate-500 font-mono">{metrics.simulator.demoPaused ? 'PAUSED' : `LIVE ${metrics.simulator.intervalMs}ms`} · C{metrics.simulator.demoCycle}</div>
              </div>

              <div className="rounded-xl border border-slate-800 bg-stadium-950/70 p-3">
                <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase text-slate-400">
                  <Database className="h-3.5 w-3.5 text-sky-400" aria-hidden="true" /> Storage &amp; Bus
                </div>
                <div className="mt-1 font-mono text-sm font-bold text-white uppercase">{metrics.storage.mode}</div>
                <div className="text-[10px] text-slate-500 font-mono">pubsub: {metrics.redis.mode}</div>
              </div>

              <div className="rounded-xl border border-slate-800 bg-stadium-950/70 p-3">
                <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase text-slate-400">
                  <Cpu className="h-3.5 w-3.5 text-purple-400" aria-hidden="true" /> Instance
                </div>
                <div className="mt-1 font-mono text-sm font-bold text-white truncate">{metrics.instance.id}</div>
                <div className="text-[10px] text-slate-500 font-mono">RSS {metrics.instance.memoryRssMb}MB · up {metrics.instance.uptimeSec}s</div>
              </div>
            </div>

            {/* Jobs + Chat Mod + Predictions */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
              <div className="rounded-xl border border-slate-800 bg-stadium-950/60 p-3">
                <h3 className="font-semibold text-white mb-2">Background Job Queue</h3>
                <div className="space-y-1 font-mono text-[11px] text-slate-300 tabular-nums">
                  <div className="flex justify-between"><span>Queued / Active</span><span>{metrics.jobs.queued} / {metrics.jobs.active}</span></div>
                  <div className="flex justify-between"><span>Completed</span><span className="text-emerald-400">{metrics.jobs.completed}</span></div>
                  <div className="flex justify-between"><span>Retried / Deduped</span><span className="text-amber-300">{metrics.jobs.retried} / {metrics.jobs.deduplicated}</span></div>
                  <div className="flex justify-between"><span>Failed</span><span className="text-rose-400">{metrics.jobs.failed}</span></div>
                </div>
              </div>

              <div className="rounded-xl border border-slate-800 bg-stadium-950/60 p-3">
                <h3 className="font-semibold text-white mb-2 flex items-center gap-1.5">
                  <MessageSquare className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" /> Chat Moderation
                </h3>
                <div className="space-y-1 font-mono text-[11px] text-slate-300 tabular-nums">
                  <div className="flex justify-between"><span>Allowed</span><span className="text-emerald-400">{metrics.chat.allowedCount}</span></div>
                  <div className="flex justify-between"><span>Blocked (422)</span><span className="text-rose-400">{metrics.chat.blockedCount}</span></div>
                  <div className="flex justify-between"><span>Rate Limited (429)</span><span className="text-amber-300">{metrics.chat.rateLimitedCount}</span></div>
                  <div className="flex justify-between"><span>Admin Deleted</span><span>{metrics.chat.deletedByAdminCount}</span></div>
                </div>
              </div>

              <div className="rounded-xl border border-slate-800 bg-stadium-950/60 p-3">
                <h3 className="font-semibold text-white mb-2">DB &amp; Predictions</h3>
                <div className="space-y-1 font-mono text-[11px] text-slate-300 tabular-nums">
                  <div className="flex justify-between"><span>Users / Balls</span><span>{metrics.storage.counts.users} / {metrics.storage.counts.balls}</span></div>
                  <div className="flex justify-between"><span>Total Picks</span><span>{metrics.predictions.total}</span></div>
                  <div className="flex justify-between"><span>Scored Picks</span><span className="text-emerald-400">{metrics.predictions.scored}</span></div>
                  <div className="flex justify-between"><span>WS Replays</span><span className="text-sky-300">{metrics.websocket.replaysServed}</span></div>
                </div>
              </div>
            </div>

            {/* Recent Events & Errors */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
              <div className="rounded-xl border border-slate-800 bg-stadium-950/60 p-3">
                <h3 className="font-semibold text-white mb-2">Recent Events</h3>
                <ul className="space-y-1 max-h-40 overflow-y-auto scrollbar-thin font-mono text-[10px]">
                  {metrics.recentEvents.slice(0, 12).map((ev) => (
                    <li key={ev.id} className="text-slate-300 border-b border-slate-800/60 pb-1">
                      <span className="text-emerald-400 uppercase mr-1">[{ev.type}]</span>
                      {ev.summary}
                    </li>
                  ))}
                </ul>
              </div>

              <div className="rounded-xl border border-slate-800 bg-stadium-950/60 p-3">
                <h3 className="font-semibold text-white mb-2 flex items-center gap-1.5">
                  <AlertTriangle className="h-3.5 w-3.5 text-amber-400" aria-hidden="true" /> Error Logs ({metrics.errorLogs.length})
                </h3>
                {metrics.errorLogs.length === 0 ? (
                  <p className="text-[11px] text-emerald-300 py-4 text-center">Zero errors recorded.</p>
                ) : (
                  <ul className="space-y-1 max-h-40 overflow-y-auto scrollbar-thin font-mono text-[10px]">
                    {metrics.errorLogs.slice(0, 12).map((e) => (
                      <li key={e.id} className="text-rose-200 border-b border-slate-800/60 pb-1">
                        <span className="text-rose-400">[{e.scope}]</span> {e.message}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
