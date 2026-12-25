import { useEffect, useRef, useState, useCallback } from 'react';
import { getWsBaseUrl } from '../lib/api';

/**
 * Native WebSocket hook with:
 *  - strict lastSeq tracking and `since=<seq>` reconnect replay
 *  - deduplication and ascending ordering of balls
 *  - exponential backoff reconnection
 *  - online/offline awareness
 *  - manual `simulateDrop()` demo helper for walkthrough verification
 */
export function useMatchSocket({
  matchId,
  initialLastSeq = 0,
  onBall,
  onCommentary,
  onChat,
  onChatDeleted,
  onLeaderboard,
  onPredictionScored,
  onInningsSummary,
  onNewCycle,
  onSimulatorState,
}) {
  const [status, setStatus] = useState('connecting'); // 'live' | 'connecting' | 'reconnecting' | 'offline' | 'simulated_drop'
  const [connectedFans, setConnectedFans] = useState(1);
  const [instanceId, setInstanceId] = useState('');
  const [lastSeq, setLastSeq] = useState(initialLastSeq);
  const [lastReplayInfo, setLastReplayInfo] = useState(null);
  const [isOffline, setIsOffline] = useState(() => !navigator.onLine);

  const lastSeqRef = useRef(initialLastSeq);
  const wsRef = useRef(null);
  const reconnectTimerRef = useRef(null);
  const dropTimerRef = useRef(null);
  const attemptRef = useRef(0);
  const unmountedRef = useRef(false);
  const simulatedDropRef = useRef(false);

  const callbacksRef = useRef({});
  callbacksRef.current = {
    onBall,
    onCommentary,
    onChat,
    onChatDeleted,
    onLeaderboard,
    onPredictionScored,
    onInningsSummary,
    onNewCycle,
    onSimulatorState,
  };

  useEffect(() => {
    if (initialLastSeq > lastSeqRef.current) {
      lastSeqRef.current = initialLastSeq;
      setLastSeq(initialLastSeq);
    }
  }, [initialLastSeq]);

  // Reset seq tracker only when switching matchId
  const prevMatchIdRef = useRef(matchId);
  useEffect(() => {
    if (prevMatchIdRef.current !== matchId) {
      prevMatchIdRef.current = matchId;
      lastSeqRef.current = 0;
      setLastSeq(0);
      setLastReplayInfo(null);
    }
  }, [matchId]);

  const connect = useCallback(() => {
    if (unmountedRef.current || simulatedDropRef.current) return;
    if (!navigator.onLine) {
      setStatus('offline');
      return;
    }

    if (wsRef.current) {
      try {
        wsRef.current.onclose = null;
        wsRef.current.close();
      } catch {
        // ignore
      }
      wsRef.current = null;
    }

    const since = Math.max(0, lastSeqRef.current);
    const url = `${getWsBaseUrl()}/ws?matchId=${encodeURIComponent(matchId)}&since=${since}`;
    setStatus(attemptRef.current > 0 ? 'reconnecting' : 'connecting');

    const ws = new WebSocket(url);
    wsRef.current = ws;

    ws.onopen = () => {
      if (unmountedRef.current) return;
      attemptRef.current = 0;
      setIsOffline(false);
      setStatus('live');
    };

    ws.onmessage = (event) => {
      let msg;
      try {
        msg = JSON.parse(event.data);
      } catch {
        return;
      }

      switch (msg.type) {
        case 'ball': {
          const seq = Number(msg.seq || 0);
          if (seq > lastSeqRef.current) {
            lastSeqRef.current = seq;
            setLastSeq(seq);
            callbacksRef.current.onBall?.(msg);
          }
          break;
        }
        case 'commentary':
          callbacksRef.current.onCommentary?.(msg);
          break;
        case 'chat':
          callbacksRef.current.onChat?.(msg);
          break;
        case 'chat_deleted':
          callbacksRef.current.onChatDeleted?.(msg);
          break;
        case 'leaderboard':
          callbacksRef.current.onLeaderboard?.(msg.leaderboard || []);
          break;
        case 'prediction_scored':
          callbacksRef.current.onPredictionScored?.(msg);
          break;
        case 'innings_summary':
          callbacksRef.current.onInningsSummary?.(msg.summary);
          break;
        case 'new_cycle':
          callbacksRef.current.onNewCycle?.(msg);
          break;
        case 'simulator_state':
          callbacksRef.current.onSimulatorState?.(msg);
          break;
        case 'replay_complete':
          if (msg.connectedFans) setConnectedFans(msg.connectedFans);
          if (msg.instanceId) setInstanceId(msg.instanceId);
          if (msg.replayed > 0) {
            setLastReplayInfo({
              replayed: msg.replayed,
              since: msg.since,
              lastSeq: msg.lastSeq,
              at: Date.now(),
            });
          }
          setStatus('live');
          break;
        case 'viewers':
          if (msg.count) setConnectedFans(msg.count);
          if (msg.instanceId) setInstanceId(msg.instanceId);
          break;
        default:
          break;
      }
    };

    ws.onerror = () => {
      // onclose handles retry
    };

    ws.onclose = () => {
      if (unmountedRef.current || simulatedDropRef.current) return;
      if (!navigator.onLine) {
        setStatus('offline');
        return;
      }
      attemptRef.current += 1;
      const delay = Math.min(8000, 400 * Math.pow(1.6, Math.min(attemptRef.current, 6)));
      setStatus('reconnecting');
      reconnectTimerRef.current = setTimeout(connect, delay);
    };
  }, [matchId]);

  useEffect(() => {
    unmountedRef.current = false;
    connect();

    const handleOnline = () => {
      setIsOffline(false);
      if (!simulatedDropRef.current) connect();
    };
    const handleOffline = () => {
      setIsOffline(true);
      setStatus('offline');
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      unmountedRef.current = true;
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current);
      if (dropTimerRef.current) clearTimeout(dropTimerRef.current);
      if (wsRef.current) {
        wsRef.current.onclose = null;
        wsRef.current.close();
      }
    };
  }, [connect]);

  // Interactive demo button: drop WS for 6 seconds so balls queue up, then reconnect with since=<lastSeq>
  const simulateDrop = useCallback(
    (durationMs = 6000) => {
      if (simulatedDropRef.current) return;
      simulatedDropRef.current = true;
      setStatus('simulated_drop');
      if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current);
      if (wsRef.current) {
        wsRef.current.onclose = null;
        wsRef.current.close();
        wsRef.current = null;
      }
      dropTimerRef.current = setTimeout(() => {
        simulatedDropRef.current = false;
        attemptRef.current = 1;
        connect();
      }, durationMs);
    },
    [connect]
  );

  const resetSeqForMatch = useCallback((seq = 0) => {
    lastSeqRef.current = seq;
    setLastSeq(seq);
  }, []);

  return {
    status,
    connectedFans,
    instanceId,
    lastSeq,
    lastReplayInfo,
    isOffline,
    simulateDrop,
    reconnectNow: () => {
      simulatedDropRef.current = false;
      if (dropTimerRef.current) clearTimeout(dropTimerRef.current);
      connect();
    },
    resetSeqForMatch,
  };
}
