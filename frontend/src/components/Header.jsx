import React from 'react';
import { Bell, BellOff, Wifi, WifiOff, RefreshCw, LogIn, LogOut, ShieldCheck, Radio, Sun, Moon, User as UserIcon, Activity } from 'lucide-react';

export function Header({
  matches,
  selectedMatchId,
  onSelectMatch,
  wsStatus,
  connectedFans,
  lastSeq,
  pushEnabled,
  onTogglePush,
  onSimulateDrop,
  onOpenAuth,
  onOpenProfile,
  onOpenAdmin,
  theme,
  onToggleTheme,
  user,
  onLogout,
}) {
  const statusConfig = {
    live: { label: 'LIVE', dot: 'bg-emerald-400 animate-pulse-live', pill: 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300' },
    connecting: { label: 'SYNC', dot: 'bg-amber-400 animate-pulse', pill: 'border-amber-500/35 bg-amber-500/10 text-amber-300' },
    reconnecting: { label: 'RECONNECT', dot: 'bg-amber-400 animate-ping', pill: 'border-amber-500/35 bg-amber-500/10 text-amber-300' },
    simulated_drop: { label: 'DROPPED', dot: 'bg-rose-400', pill: 'border-rose-500/40 bg-rose-500/15 text-rose-300' },
    offline: { label: 'OFFLINE', dot: 'bg-slate-400', pill: 'border-slate-500/40 bg-slate-800/80 text-slate-300' },
  };
  const st = statusConfig[wsStatus] || statusConfig.connecting;

  return (
    <header className="sticky top-0 z-40 border-b border-slate-800/80 bg-stadium-950/90 backdrop-blur-xl">
      <a href="#main-content" className="sr-skip bg-emerald-600 px-3 py-2 text-sm font-semibold text-white">
        Skip to live scoreboard
      </a>

      <div className="mx-auto flex max-w-7xl items-center justify-between gap-2 px-3 py-2.5 sm:px-5">
        {/* Brand */}
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-500 to-teal-700 shadow-emeraldGlow">
            <Radio className="h-5 w-5 text-slate-950" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <h1 className="font-display text-[15px] font-bold tracking-tight text-white sm:text-lg whitespace-nowrap">
                Krikbuzz <span className="text-emerald-400">Live</span>
              </h1>
              <span
                className={`inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-[9px] sm:px-2 sm:text-[10px] font-bold tracking-wider ${st.pill}`}
                role="status"
                aria-live="polite"
              >
                <span className={`h-1.5 w-1.5 rounded-full ${st.dot}`} aria-hidden="true" />
                {st.label}
              </span>
            </div>
            <p className="hidden text-[11px] text-slate-400 sm:block font-mono tabular-nums">
              seq #{lastSeq} · {connectedFans} watching
            </p>
          </div>
        </div>

        {/* Actions */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {/* Walkthrough helper: test zero-gap reconnect replay live */}
          <button
            type="button"
            onClick={onSimulateDrop}
            disabled={wsStatus === 'simulated_drop' || wsStatus === 'offline'}
            title="Drop WebSocket for 6s then reconnect with since=lastSeq to demo replay"
            aria-label="Simulate network drop and replay missed balls"
            className="hidden md:inline-flex items-center gap-1.5 rounded-lg border border-slate-700/80 bg-stadium-850 px-2.5 py-1.5 text-xs font-medium text-slate-300 transition hover:border-amber-500/50 hover:text-amber-200 disabled:opacity-45"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${wsStatus === 'simulated_drop' ? 'animate-spin text-amber-400' : ''}`} aria-hidden="true" />
            Test Replay
          </button>

          {/* Dark / Light Theme Toggle */}
          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={theme === 'light' ? 'Switch to dark theme' : 'Switch to light theme'}
            title={theme === 'light' ? 'Dark mode' : 'Light mode'}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-700/80 bg-stadium-850 text-slate-300 transition hover:border-slate-600 sm:h-9 sm:w-9"
          >
            {theme === 'light' ? <Moon className="h-4 w-4" aria-hidden="true" /> : <Sun className="h-4 w-4 text-amber-300" aria-hidden="true" />}
          </button>

          {/* Push notification toggle (Bonus) */}
          <button
            type="button"
            onClick={onTogglePush}
            aria-pressed={pushEnabled}
            aria-label={pushEnabled ? 'Disable wicket notifications' : 'Enable wicket push notifications'}
            title={pushEnabled ? 'Wicket alerts ON' : 'Enable wicket push alerts'}
            className={`inline-flex h-8 w-8 items-center justify-center rounded-lg border transition sm:h-9 sm:w-auto sm:px-2.5 sm:gap-1.5 ${
              pushEnabled
                ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                : 'border-slate-700/80 bg-stadium-850 text-slate-300 hover:border-slate-600'
            }`}
          >
            {pushEnabled ? <Bell className="h-4 w-4" aria-hidden="true" /> : <BellOff className="h-4 w-4" aria-hidden="true" />}
            <span className="hidden lg:inline text-xs font-medium">{pushEnabled ? 'Alerts On' : 'Alerts'}</span>
          </button>

          {/* Auth control */}
          {user ? (
            <div className="flex items-center gap-1.5">
              {user.role === 'admin' && (
                <button
                  type="button"
                  onClick={onOpenAdmin}
                  aria-label="Open admin telemetry dashboard"
                  title="Admin Telemetry Dashboard"
                  className="inline-flex h-8 items-center gap-1 rounded-lg border border-amber-500/45 bg-amber-500/15 px-2.5 text-xs font-semibold text-amber-300 transition hover:bg-amber-500/25 sm:h-9"
                >
                  <Activity className="h-3.5 w-3.5" aria-hidden="true" />
                  <span className="hidden sm:inline">Admin</span>
                </button>
              )}
              <button
                type="button"
                onClick={onOpenProfile}
                aria-label="Open user profile"
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-700/70 bg-stadium-850 px-2.5 text-xs font-medium text-slate-200 transition hover:border-emerald-500/50 sm:h-9"
              >
                {user.role === 'admin' ? (
                  <ShieldCheck className="h-3.5 w-3.5 text-amber-400" aria-hidden="true" />
                ) : (
                  <UserIcon className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
                )}
                <span className="hidden sm:inline max-w-[100px] truncate">{user.name}</span>
              </button>
              <button
                type="button"
                onClick={onLogout}
                aria-label="Log out"
                className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-700/80 bg-stadium-850 px-2 text-xs font-medium text-slate-300 transition hover:border-rose-500/50 hover:text-rose-200 sm:h-9 sm:px-2.5"
              >
                <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="hidden md:inline">Sign out</span>
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={onOpenAuth}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-emerald-500 px-3 text-xs font-semibold text-slate-950 transition hover:bg-emerald-400 sm:h-9 sm:text-sm"
            >
              <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Sign in</span>
            </button>
          )}
        </div>
      </div>

      {/* Match Switcher Strip */}
      {matches.length > 0 && (
        <nav aria-label="Matches" className="border-t border-slate-800/70 bg-stadium-900/70">
          <div className="mx-auto flex max-w-7xl items-center gap-2 overflow-x-auto px-3 py-1.5 scrollbar-thin sm:px-5">
            {matches.map((m) => {
              const active = m.id === selectedMatchId;
              const sc = m.scorecard;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => onSelectMatch(m.id)}
                  aria-current={active ? 'true' : undefined}
                  className={`flex shrink-0 items-center gap-2 rounded-lg border px-2.5 py-1 text-left text-xs transition ${
                    active
                      ? 'border-emerald-500/50 bg-emerald-500/10 text-white'
                      : 'border-slate-800 bg-stadium-950/60 text-slate-400 hover:border-slate-700 hover:text-slate-200'
                  }`}
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      m.status === 'live' ? 'bg-emerald-400' : m.status === 'completed' ? 'bg-slate-400' : 'bg-amber-400'
                    }`}
                    aria-hidden="true"
                  />
                  <span className="font-semibold">
                    {m.teamA.shortName} vs {m.teamB.shortName}
                  </span>
                  {sc && sc.overs !== '0.0' && (
                    <span className="font-mono tabular-nums text-[11px] text-emerald-300">
                      {sc.runs}/{sc.wickets} ({sc.overs})
                    </span>
                  )}
                  {m.id === 'demo' && (
                    <span className="rounded bg-slate-800 px-1 text-[9px] font-bold uppercase text-slate-300">
                      DEMO
                    </span>
                  )}
                </button>
              );
            })}
            <div className="ml-auto hidden sm:flex items-center gap-1 text-[11px] text-slate-500 shrink-0 pl-2">
              {wsStatus === 'offline' ? (
                <><WifiOff className="h-3 w-3 text-rose-400" aria-hidden="true" /> Offline cached</>
              ) : (
                <><Wifi className="h-3 w-3 text-emerald-400" aria-hidden="true" /> WebSocket /ws</>
              )}
            </div>
          </div>
        </nav>
      )}
    </header>
  );
}
