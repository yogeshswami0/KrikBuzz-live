import { WebSocketServer, WebSocket } from 'ws';
import { store } from './store.js';
import { pubsub } from './pubsub.js';

/**
 * Native WebSocket Hub at /ws?matchId=<id>&since=<seq>
 *
 * Guarantees for M3 (Realtime & Reconnect Replay):
 *  1. Zero-gap buffered replay: while reading missed balls (seq > since) from DB,
 *     any live balls broadcast concurrently are buffered on the client state.
 *     Once replay finishes, buffered balls with seq > lastSentSeq are flushed in
 *     strict ascending seq order BEFORE the client transitions to live streaming.
 *  2. Sub-second fan-out: broadcasts a pre-serialized JSON frame to every client
 *     subscribed to the match (works cleanly across 50+ or 1,000+ connections).
 *  3. Horizontal scaling (G1): consumes events from Redis Pub/Sub (or local bus).
 */
const MAX_BUFFERED_BYTES = 1024 * 1024; // 1 MB slow-client backpressure cap

export class MatchWebSocketHub {
  constructor() {
    this.wss = null;
    this.rooms = new Map(); // matchId -> Set<ws>
    this.unsubscribePubSub = null;
    this.heartbeatInterval = null;
    this.stats = {
      peakConnections: 0,
      totalConnectionsServed: 0,
      messagesSent: 0,
      replaysServed: 0,
      droppedSlowClients: 0,
    };
  }

  attach(httpServer) {
    this.wss = new WebSocketServer({ noServer: true });

    httpServer.on('upgrade', (req, socket, head) => {
      try {
        const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
        if (url.pathname !== '/ws') {
          socket.write('HTTP/1.1 404 Not Found\r\n\r\n');
          socket.destroy();
          return;
        }
        this.wss.handleUpgrade(req, socket, head, (ws) => {
          this.wss.emit('connection', ws, req, url);
        });
      } catch {
        socket.destroy();
      }
    });

    this.wss.on('connection', (ws, _req, url) => {
      this._handleConnection(ws, url);
    });

    // Subscribe to Redis / local PubSub bus
    this.unsubscribePubSub = pubsub.subscribe((event) => {
      this._onBusEvent(event);
    });

    // Heartbeat to prune half-open connections
    this.heartbeatInterval = setInterval(() => {
      if (!this.wss) return;
      for (const ws of this.wss.clients) {
        if (ws._isAlive === false) {
          ws.terminate();
          continue;
        }
        ws._isAlive = false;
        try {
          ws.ping();
        } catch {
          ws.terminate();
        }
      }
    }, 25000);
  }

  async _handleConnection(ws, url) {
    const matchId = url.searchParams.get('matchId') || 'demo';
    const sinceParam = url.searchParams.get('since');
    const hasSince = sinceParam !== null && sinceParam !== '';
    const parsedSince = hasSince ? Number(sinceParam) : 0;
    const sinceSeq = Number.isFinite(parsedSince) && parsedSince >= 0 ? Math.floor(parsedSince) : 0;

    ws._isAlive = true;
    ws._matchId = matchId;
    ws._replaying = true;
    ws._lastSentSeq = sinceSeq;
    ws._replayBuffer = [];

    ws.on('pong', () => {
      ws._isAlive = true;
    });

    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString());
        if (msg.type === 'ping') {
          this._safeSend(ws, JSON.stringify({ type: 'pong', ts: Date.now() }));
        }
      } catch {
        // Ignore malformed client frames
      }
    });

    ws.on('close', () => this._removeClient(matchId, ws));
    ws.on('error', () => this._removeClient(matchId, ws));

    this._addClient(matchId, ws);

    // Zero-gap replay: fetch all stored balls with seq > sinceSeq
    try {
      const missedBalls = await store.getBallsSince(matchId, sinceSeq);
      if (ws.readyState !== WebSocket.OPEN) return;

      for (const ball of missedBalls) {
        const frame = JSON.stringify({ ...ball, type: 'ball', replayed: true });
        this._safeSend(ws, frame);
        if (ball.seq > ws._lastSentSeq) {
          ws._lastSentSeq = ball.seq;
        }
      }

      // Flush any live balls that arrived while DB query was in flight, deduped & ordered
      const bufferedBalls = ws._replayBuffer
        .filter((ev) => ev.type === 'ball' && Number(ev.seq) > ws._lastSentSeq)
        .sort((a, b) => Number(a.seq) - Number(b.seq));
      const bufferedOther = ws._replayBuffer.filter((ev) => ev.type !== 'ball');

      for (const ev of bufferedBalls) {
        if (ev.seq > ws._lastSentSeq) {
          this._safeSend(ws, JSON.stringify(ev));
          ws._lastSentSeq = ev.seq;
        }
      }

      ws._replayBuffer = [];
      ws._replaying = false;
      if (missedBalls.length > 0) this.stats.replaysServed += 1;

      // Notify client that replay is caught up (live stream follows)
      this._safeSend(
        ws,
        JSON.stringify({
          type: 'replay_complete',
          matchId,
          since: sinceSeq,
          replayed: missedBalls.length,
          lastSeq: ws._lastSentSeq,
          connectedFans: this.getClientCount(matchId),
          instanceId: pubsub.getStatus().instanceId,
        })
      );

      for (const ev of bufferedOther) {
        this._safeSend(ws, JSON.stringify(ev));
      }

      // Broadcast updated viewer count lightly
      this._broadcastRoomCount(matchId);
    } catch (err) {
      console.error('[WS] Replay error:', err.message);
      ws._replaying = false;
      ws._replayBuffer = [];
    }
  }

  _onBusEvent(event) {
    const matchId = event.matchId || 'demo';
    const room = this.rooms.get(matchId);
    if (!room || room.size === 0) return;

    // Strip internal pubsub metadata before sending to fans
    const { _origin, _ts, ...publicEvent } = event;
    void _origin;
    void _ts;

    const frame = JSON.stringify(publicEvent);

    for (const ws of room) {
      if (ws.readyState !== WebSocket.OPEN) continue;

      if (ws._replaying) {
        ws._replayBuffer.push(publicEvent);
        continue;
      }

      if (publicEvent.type === 'ball') {
        const seq = Number(publicEvent.seq || 0);
        if (seq <= ws._lastSentSeq) continue; // deduplicate
        ws._lastSentSeq = seq;
      }

      this._safeSend(ws, frame);
    }
  }

  _broadcastRoomCount(matchId) {
    const room = this.rooms.get(matchId);
    if (!room || room.size === 0) return;
    const frame = JSON.stringify({
      type: 'viewers',
      matchId,
      count: room.size,
      instanceId: pubsub.getStatus().instanceId,
    });
    for (const ws of room) {
      if (ws.readyState === WebSocket.OPEN && !ws._replaying) {
        this._safeSend(ws, frame);
      }
    }
  }

  _addClient(matchId, ws) {
    if (!this.rooms.has(matchId)) {
      this.rooms.set(matchId, new Set());
    }
    this.rooms.get(matchId).add(ws);
    this.stats.totalConnectionsServed += 1;
    const total = this.getClientCount();
    if (total > this.stats.peakConnections) this.stats.peakConnections = total;
  }

  _removeClient(matchId, ws) {
    const room = this.rooms.get(matchId);
    if (room) {
      room.delete(ws);
      if (room.size === 0) {
        this.rooms.delete(matchId);
      } else {
        this._broadcastRoomCount(matchId);
      }
    }
  }

  _safeSend(ws, frame) {
    if (ws.readyState !== WebSocket.OPEN) return;
    // Slow-client backpressure protection: disconnect severely lagged sockets
    if (ws.bufferedAmount > MAX_BUFFERED_BYTES) {
      this.stats.droppedSlowClients += 1;
      try {
        ws.close(1008, 'Slow consumer backpressure limit exceeded');
      } catch {
        ws.terminate();
      }
      return;
    }
    try {
      ws.send(frame);
      this.stats.messagesSent += 1;
    } catch {
      // Ignore transient write error
    }
  }

  getMetrics() {
    const perMatch = {};
    for (const [mId, set] of this.rooms.entries()) {
      perMatch[mId] = set.size;
    }
    return {
      connectedClients: this.getClientCount(),
      peakConnections: this.stats.peakConnections,
      totalConnectionsServed: this.stats.totalConnectionsServed,
      messagesSent: this.stats.messagesSent,
      replaysServed: this.stats.replaysServed,
      droppedSlowClients: this.stats.droppedSlowClients,
      perMatch,
    };
  }

  getClientCount(matchId) {
    if (matchId) return this.rooms.get(matchId)?.size || 0;
    let total = 0;
    for (const set of this.rooms.values()) total += set.size;
    return total;
  }

  close() {
    if (this.heartbeatInterval) clearInterval(this.heartbeatInterval);
    this.unsubscribePubSub?.();
    if (this.wss) {
      for (const ws of this.wss.clients) {
        ws.terminate();
      }
      this.wss.close();
    }
  }
}

export const wsHub = new MatchWebSocketHub();
