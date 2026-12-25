import React, { useState, useEffect, useCallback, useRef } from 'react';
import { Radio, ClipboardList, Trophy, MessageSquare, Bot, RefreshCw } from 'lucide-react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { apiRequest } from './lib/api';
import { saveMatchSnapshot, loadMatchSnapshot } from './lib/offlineCache';
import { useMatchSocket } from './hooks/useMatchSocket';
import { Header } from './components/Header';
import { Scoreboard } from './components/Scoreboard';
import { BallFeed } from './components/BallFeed';
import { ScorecardTab } from './components/ScorecardTab';
import { PredictionsPanel } from './components/PredictionsPanel';
import { ChatPanel } from './components/ChatPanel';
import { AskMatchPanel } from './components/AskMatchPanel';
import { AdminPanel } from './components/AdminPanel';
import { AuthModal } from './components/AuthModal';
import { ProfileModal } from './components/ProfileModal';
import { AdminDashboardModal } from './components/AdminDashboardModal';
import { ToastContainer } from './components/ToastContainer';

const MOBILE_TABS = [
  { id: 'feed', label: 'Live', icon: Radio },
  { id: 'scorecard', label: 'Card', icon: ClipboardList },
  { id: 'predict', label: 'Predict', icon: Trophy },
  { id: 'chat', label: 'Chat', icon: MessageSquare },
  { id: 'ask', label: 'Ask AI', icon: Bot },
];

function MatchCentre() {
  const { user, logout, isAdmin } = useAuth();
  const [matches, setMatches] = useState([]);
  const [selectedMatchId, setSelectedMatchId] = useState('demo');
  const [match, setMatch] = useState(null);
  const [scorecard, setScorecard] = useState(null);
  const [balls, setBalls] = useState([]);
  const [inningsSummaries, setInningsSummaries] = useState([]);
  const [chatMessages, setChatMessages] = useState([]);
  const [leaderboard, setLeaderboard] = useState([]);
  const [myPredictions, setMyPredictions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [isCachedOffline, setIsCachedOffline] = useState(false);

  const [mainTab, setMainTab] = useState('feed'); // desktop left tabs: 'feed' | 'scorecard'
  const [sideTab, setSideTab] = useState('predict'); // desktop right tabs: 'predict' | 'chat' | 'ask'
  const [mobileTab, setMobileTab] = useState('feed'); // mobile single tab

  const [authOpen, setAuthOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [adminOpen, setAdminOpen] = useState(false);
  const [theme, setTheme] = useState(() => {
    try {
      return localStorage.getItem('krikbuzz_theme') === 'light' ? 'light' : 'dark';
    } catch {
      return 'dark';
    }
  });
  const [toasts, setToasts] = useState([]);

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'light') {
      root.classList.add('light');
      root.classList.remove('dark');
    } else {
      root.classList.add('dark');
      root.classList.remove('light');
    }
    try {
      localStorage.setItem('krikbuzz_theme', theme);
    } catch {
      // ignore
    }
  }, [theme]);
  const [pushEnabled, setPushEnabled] = useState(() => {
    try {
      return typeof Notification !== 'undefined' && Notification.permission === 'granted' && localStorage.getItem('krikbuzz_push') === '1';
    } catch {
      return false;
    }
  });
  const pushEnabledRef = useRef(pushEnabled);
  pushEnabledRef.current = pushEnabled;

  const toastIdRef = useRef(1);
  const addToast = useCallback((toast) => {
    const id = toastIdRef.current++;
    setToasts((prev) => [...prev.slice(-3), { id, ...toast }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, toast.duration || 4500);
  }, []);

  const dismissToast = useCallback((id) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  // Bonus: Browser push notification for wickets
  const fireWicketNotification = useCallback(
    (ball) => {
      if (!ball?.isWicket) return;
      const title = `WICKET! ${ball.dismissedBatter || ball.batter} OUT`;
      const body = `${ball.bowler} strikes (${ball.wicketType || 'caught'}) · ${ball.scorecard?.battingShort || ''} ${ball.scorecard?.runs ?? ''}/${ball.scorecard?.wickets ?? ''} (${ball.scorecard?.overs ?? ''})`;

      addToast({ type: 'wicket', title, message: body, duration: 6000 });

      if (!pushEnabledRef.current || typeof Notification === 'undefined' || Notification.permission !== 'granted') {
        return;
      }
      if ('serviceWorker' in navigator) {
        navigator.serviceWorker.ready
          .then((reg) => {
            reg.showNotification(title, {
              body,
              icon: '/icon.svg',
              badge: '/icon.svg',
              tag: `wicket-${ball.matchId}-${ball.seq}`,
              renotify: true,
            });
          })
          .catch(() => {
            new Notification(title, { body, icon: '/icon.svg' });
          });
      } else {
        new Notification(title, { body, icon: '/icon.svg' });
      }
    },
    [addToast]
  );

  const togglePush = async () => {
    if (typeof Notification === 'undefined') {
      addToast({ type: 'error', title: 'Not supported', message: 'Browser notifications are not supported on this device.' });
      return;
    }
    if (pushEnabled) {
      setPushEnabled(false);
      localStorage.setItem('krikbuzz_push', '0');
      addToast({ type: 'info', title: 'Wicket alerts muted', message: 'You will still see in-app wicket flashes.' });
      return;
    }
    try {
      const permission = await Notification.requestPermission();
      if (permission === 'granted') {
        setPushEnabled(true);
        localStorage.setItem('krikbuzz_push', '1');
        addToast({ type: 'success', title: 'Wicket push alerts enabled', message: 'You will get notified whenever a wicket falls.' });
      } else {
        addToast({ type: 'error', title: 'Permission blocked', message: 'Allow notifications in your browser settings to enable wicket alerts.' });
      }
    } catch {
      addToast({ type: 'error', title: 'Error', message: 'Could not enable notifications.' });
    }
  };

  // Fetch matches list
  const fetchMatches = useCallback(async () => {
    try {
      const res = await apiRequest('/api/matches');
      if (Array.isArray(res.matches)) setMatches(res.matches);
    } catch {
      // ignore if offline
    }
  }, []);

  useEffect(() => {
    fetchMatches();
    const id = setInterval(fetchMatches, 15000);
    return () => clearInterval(id);
  }, [fetchMatches]);

  // Load selected match data (with offline cache fallback for PWA bonus!)
  const loadMatchData = useCallback(async (mId) => {
    setLoading(true);
    setLoadError('');
    setIsCachedOffline(false);

    try {
      const [detailRes, ballsRes, chatRes, lbRes] = await Promise.all([
        apiRequest(`/api/matches/${encodeURIComponent(mId)}`),
        apiRequest(`/api/matches/${encodeURIComponent(mId)}/balls?since=0`),
        apiRequest(`/api/matches/${encodeURIComponent(mId)}/chat?limit=60`),
        apiRequest(`/api/matches/${encodeURIComponent(mId)}/leaderboard`),
      ]);

      setMatch(detailRes.match);
      setScorecard(detailRes.scorecard);
      setInningsSummaries(detailRes.match?.inningsSummaries || []);
      const loadedBalls = ballsRes.balls || [];
      setBalls(loadedBalls);
      setChatMessages(chatRes.messages || []);
      setLeaderboard(lbRes.leaderboard || []);

      saveMatchSnapshot(mId, {
        match: detailRes.match,
        scorecard: detailRes.scorecard,
        balls: loadedBalls,
        lastSeq: detailRes.lastSeq || ballsRes.lastSeq || 0,
      });
    } catch (err) {
      const cached = loadMatchSnapshot(mId);
      if (cached) {
        setMatch(cached.match);
        setScorecard(cached.scorecard);
        setBalls(cached.balls || []);
        setInningsSummaries(cached.match?.inningsSummaries || []);
        setIsCachedOffline(true);
      } else {
        setLoadError(err.message || 'Could not load match data.');
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadMatchData(selectedMatchId);
  }, [selectedMatchId, loadMatchData]);

  // Load user's own predictions when logged in or match changes
  const fetchMyPredictions = useCallback(async () => {
    if (!user) {
      setMyPredictions([]);
      return;
    }
    try {
      const res = await apiRequest(`/api/matches/${encodeURIComponent(selectedMatchId)}/predictions/me`);
      setMyPredictions(res.predictions || []);
    } catch {
      // ignore
    }
  }, [user, selectedMatchId]);

  useEffect(() => {
    fetchMyPredictions();
  }, [fetchMyPredictions]);

  // Refresh full scorecard lightly after ball / over events so batting/bowling tables stay exact
  const refreshScorecardOnly = useCallback(async (mId) => {
    try {
      const detailRes = await apiRequest(`/api/matches/${encodeURIComponent(mId)}`);
      setMatch(detailRes.match);
      setScorecard(detailRes.scorecard);
      setInningsSummaries(detailRes.match?.inningsSummaries || []);
    } catch {
      // ignore transient error
    }
  }, []);

  // Native WebSocket Hub Integration (M3)
  const handleBall = useCallback(
    (ball) => {
      setIsCachedOffline(false);
      setBalls((prev) => {
        if (prev.some((b) => b.seq === ball.seq)) return prev;
        const next = [...prev, ball].sort((a, b) => a.seq - b.seq);
        if (ball.scorecard) {
          saveMatchSnapshot(selectedMatchId, {
            match,
            scorecard: ball.scorecard,
            balls: next,
            lastSeq: ball.seq,
          });
        }
        return next;
      });

      if (ball.scorecard) {
        setScorecard((prev) => ({
          ...(prev || {}),
          ...ball.scorecard,
          lastSeq: ball.seq,
        }));
      }

      if (ball.isWicket && !ball.replayed) {
        fireWicketNotification(ball);
      }

      // Sync detailed batting/bowling card silently after live balls
      if (!ball.replayed) {
        refreshScorecardOnly(selectedMatchId);
      }
    },
    [selectedMatchId, match, fireWicketNotification, refreshScorecardOnly]
  );

  const handleCommentary = useCallback((ev) => {
    setBalls((prev) =>
      prev.map((b) =>
        b.seq === ev.seq ? { ...b, commentary: ev.commentary, commentarySource: ev.source } : b
      )
    );
  }, []);

  const handleChat = useCallback((ev) => {
    const incoming = ev.message;
    if (!incoming) return;
    setChatMessages((prev) => {
      if (prev.some((m) => m.id === incoming.id)) return prev;
      return [...prev.slice(-119), incoming];
    });
  }, []);

  const handleChatDeleted = useCallback((ev) => {
    if (!ev.messageId) return;
    setChatMessages((prev) => prev.filter((m) => String(m.id) !== String(ev.messageId)));
  }, []);

  const handleLeaderboard = useCallback((lb) => {
    setLeaderboard(lb);
  }, []);

  const handlePredictionScored = useCallback(
    (ev) => {
      fetchMyPredictions();
      addToast({
        type: 'info',
        title: `Over ${ev.over} scored!`,
        message: `${ev.actualRuns} runs (${ev.actualBucket} bucket) — leaderboard updated.`,
      });
    },
    [fetchMyPredictions, addToast]
  );

  const handleInningsSummary = useCallback(
    (summary) => {
      if (!summary) return;
      setInningsSummaries((prev) => [...prev, summary].slice(-6));
      addToast({
        type: 'success',
        title: `Innings ${summary.innings} AI Summary ready`,
        message: `${summary.battingTeam} finished on ${summary.totalRuns}/${summary.wickets} (${summary.overs} ov).`,
      });
    },
    [addToast]
  );

  const handleNewCycle = useCallback(
    (ev) => {
      addToast({ type: 'info', title: 'New Match Started!', message: ev.message || 'Looping fresh match cycle.' });
      refreshScorecardOnly(selectedMatchId);
      fetchMyPredictions();
    },
    [addToast, refreshScorecardOnly, selectedMatchId, fetchMyPredictions]
  );

  const handleSimulatorState = useCallback((ev) => {
    setMatch((prev) => (prev ? { ...prev, isPaused: ev.isPaused } : prev));
  }, []);

  const { status: wsStatus, connectedFans, lastSeq, lastReplayInfo, simulateDrop } = useMatchSocket({
    matchId: selectedMatchId,
    initialLastSeq: scorecard?.lastSeq || 0,
    onBall: handleBall,
    onCommentary: handleCommentary,
    onChat: handleChat,
    onChatDeleted: handleChatDeleted,
    onLeaderboard: handleLeaderboard,
    onPredictionScored: handlePredictionScored,
    onInningsSummary: handleInningsSummary,
    onNewCycle: handleNewCycle,
    onSimulatorState: handleSimulatorState,
  });

  const lastBall = balls.length > 0 ? balls[balls.length - 1] : null;

  return (
    <div className="min-h-screen flex flex-col">
      <Header
        matches={matches}
        selectedMatchId={selectedMatchId}
        onSelectMatch={(id) => {
          setSelectedMatchId(id);
          setLoadError('');
        }}
        wsStatus={wsStatus}
        connectedFans={connectedFans}
        lastSeq={lastSeq}
        pushEnabled={pushEnabled}
        onTogglePush={togglePush}
        onSimulateDrop={() => {
          simulateDrop(6000);
          addToast({
            type: 'info',
            title: 'Simulated drop (6s)',
            message: `Paused stream at seq #${lastSeq}. Reconnecting automatically to replay missed balls...`,
            duration: 5500,
          });
        }}
        onOpenAuth={() => setAuthOpen(true)}
        onOpenProfile={() => setProfileOpen(true)}
        onOpenAdmin={() => setAdminOpen(true)}
        theme={theme}
        onToggleTheme={() => setTheme((t) => (t === 'light' ? 'dark' : 'light'))}
        user={user}
        onLogout={() => {
          logout();
          addToast({ type: 'info', title: 'Signed out', message: 'Your token was revoked and session cleared.' });
        }}
      />

      <main id="main-content" className="mx-auto w-full max-w-7xl flex-1 px-3 py-4 sm:px-5 space-y-4 pb-20 lg:pb-8">
        {loadError && !match ? (
          <div className="stadium-card rounded-2xl p-8 text-center space-y-3" role="alert">
            <p className="text-sm font-semibold text-rose-300">{loadError}</p>
            <button
              type="button"
              onClick={() => loadMatchData(selectedMatchId)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" /> Retry
            </button>
          </div>
        ) : (
          <>
            {/* Hero Live Scoreboard */}
            <Scoreboard
              match={match}
              scorecard={scorecard}
              lastBall={lastBall}
              wsStatus={wsStatus}
              isCachedOffline={isCachedOffline}
              lastReplayInfo={lastReplayInfo}
              onSimulateDrop={() => simulateDrop(6000)}
            />

            {/* Admin-only Simulator Controls */}
            {isAdmin && (
              <AdminPanel
                match={match}
                onToast={addToast}
                onSimulated={() => refreshScorecardOnly(selectedMatchId)}
              />
            )}

            {/* Mobile Tab Navigation (hidden on lg+) */}
            <div className="lg:hidden grid grid-cols-5 gap-1 rounded-xl border border-slate-800 bg-stadium-900/90 p-1" role="tablist" aria-label="Match centre sections">
              {MOBILE_TABS.map(({ id, label, icon: Icon }) => (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={mobileTab === id}
                  onClick={() => setMobileTab(id)}
                  className={`flex flex-col items-center gap-0.5 rounded-lg py-1.5 text-[10px] font-semibold transition ${
                    mobileTab === id
                      ? 'bg-emerald-500 text-slate-950'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{label}</span>
                </button>
              ))}
            </div>

            {/* Desktop 2-Column Layout */}
            <div className="hidden lg:grid lg:grid-cols-12 lg:gap-4 items-start">
              {/* Left 7 columns: Ball Feed / Scorecard */}
              <div className="lg:col-span-7 space-y-3">
                <div className="inline-flex rounded-xl border border-slate-800 bg-stadium-900/80 p-1" role="tablist" aria-label="Match feed view">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={mainTab === 'feed'}
                    onClick={() => setMainTab('feed')}
                    className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition ${
                      mainTab === 'feed' ? 'bg-emerald-500 text-slate-950' : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    Ball-by-Ball Commentary
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={mainTab === 'scorecard'}
                    onClick={() => setMainTab('scorecard')}
                    className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition ${
                      mainTab === 'scorecard' ? 'bg-emerald-500 text-slate-950' : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    Full Scorecard &amp; Highlights
                  </button>
                </div>

                {mainTab === 'feed' ? (
                  <BallFeed balls={balls} loading={loading} />
                ) : (
                  <ScorecardTab scorecard={scorecard} inningsSummaries={inningsSummaries} />
                )}
              </div>

              {/* Right 5 columns: Predictions / Chat / Ask AI */}
              <div className="lg:col-span-5 space-y-3">
                <div className="grid grid-cols-3 gap-1 rounded-xl border border-slate-800 bg-stadium-900/80 p-1" role="tablist" aria-label="Interactive panels">
                  {[
                    { id: 'predict', label: 'Predictions', icon: Trophy },
                    { id: 'chat', label: 'Fan Chat', icon: MessageSquare },
                    { id: 'ask', label: 'Ask Match', icon: Bot },
                  ].map(({ id, label, icon: Icon }) => (
                    <button
                      key={id}
                      type="button"
                      role="tab"
                      aria-selected={sideTab === id}
                      onClick={() => setSideTab(id)}
                      className={`inline-flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-semibold transition ${
                        sideTab === id ? 'bg-emerald-500 text-slate-950' : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                      {label}
                    </button>
                  ))}
                </div>

                {sideTab === 'predict' && (
                  <PredictionsPanel
                    matchId={selectedMatchId}
                    scorecard={scorecard}
                    user={user}
                    myPredictions={myPredictions}
                    leaderboard={leaderboard}
                    onPredictionSubmitted={(pred) => setMyPredictions((prev) => [pred, ...prev])}
                    onRequireAuth={() => setAuthOpen(true)}
                    onToast={addToast}
                  />
                )}
                {sideTab === 'chat' && (
                  <ChatPanel
                    matchId={selectedMatchId}
                    messages={chatMessages}
                    user={user}
                    onRequireAuth={() => setAuthOpen(true)}
                    onMessageSent={(msg) =>
                      setChatMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]))
                    }
                    onMessageDeleted={(msgId) =>
                      setChatMessages((prev) => prev.filter((m) => String(m.id) !== String(msgId)))
                    }
                  />
                )}
                {sideTab === 'ask' && <AskMatchPanel matchId={selectedMatchId} />}
              </div>
            </div>

            {/* Mobile Single Active View */}
            <div className="lg:hidden">
              {mobileTab === 'feed' && <BallFeed balls={balls} loading={loading} />}
              {mobileTab === 'scorecard' && <ScorecardTab scorecard={scorecard} inningsSummaries={inningsSummaries} />}
              {mobileTab === 'predict' && (
                <PredictionsPanel
                  matchId={selectedMatchId}
                  scorecard={scorecard}
                  user={user}
                  myPredictions={myPredictions}
                  leaderboard={leaderboard}
                  onPredictionSubmitted={(pred) => setMyPredictions((prev) => [pred, ...prev])}
                  onRequireAuth={() => setAuthOpen(true)}
                  onToast={addToast}
                />
              )}
              {mobileTab === 'chat' && (
                <ChatPanel
                  matchId={selectedMatchId}
                  messages={chatMessages}
                  user={user}
                  onRequireAuth={() => setAuthOpen(true)}
                  onMessageSent={(msg) =>
                    setChatMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]))
                  }
                  onMessageDeleted={(msgId) =>
                    setChatMessages((prev) => prev.filter((m) => String(m.id) !== String(msgId)))
                  }
                />
              )}
              {mobileTab === 'ask' && <AskMatchPanel matchId={selectedMatchId} />}
            </div>
          </>
        )}
      </main>

      <AuthModal
        open={authOpen}
        onClose={() => setAuthOpen(false)}
        onSuccess={(u) =>
          addToast({ type: 'success', title: `Welcome, ${u.name}!`, message: `Signed in as ${u.role}.` })
        }
      />

      <ProfileModal
        open={profileOpen}
        onClose={() => setProfileOpen(false)}
        onToast={addToast}
      />

      <AdminDashboardModal
        open={adminOpen}
        onClose={() => setAdminOpen(false)}
      />

      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <MatchCentre />
    </AuthProvider>
  );
}
