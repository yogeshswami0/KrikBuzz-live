import { EventEmitter } from 'events';
import Redis from 'ioredis';

const CHANNEL = 'krikbuzz:realtime:v1';

/**
 * Pub/Sub abstraction supporting multi-instance WebSocket fan-out via Redis (G1)
 * with zero-config local EventEmitter fallback when REDIS_URL is not configured.
 */
class PubSubBus {
  constructor() {
    this.localBus = new EventEmitter();
    this.localBus.setMaxListeners(0);
    this.pub = null;
    this.sub = null;
    this.mode = 'local';
    this.instanceId = process.env.INSTANCE_ID || `inst-${process.pid}`;
  }

  async init() {
    const redisUrl = process.env.REDIS_URL;
    if (!redisUrl) {
      this.mode = 'local';
      console.log(`[PubSub] Local EventEmitter mode (set REDIS_URL to scale across instances)`);
      return this.mode;
    }

    try {
      this.pub = new Redis(redisUrl, {
        maxRetriesPerRequest: 2,
        retryStrategy: (times) => Math.min(times * 250, 3000),
      });
      this.sub = new Redis(redisUrl, {
        maxRetriesPerRequest: 2,
        retryStrategy: (times) => Math.min(times * 250, 3000),
      });

      this.pub.on('error', (err) => console.warn('[PubSub] Redis pub error:', err.message));
      this.sub.on('error', (err) => console.warn('[PubSub] Redis sub error:', err.message));

      await this.sub.subscribe(CHANNEL);
      this.sub.on('message', (channel, raw) => {
        if (channel !== CHANNEL) return;
        try {
          const event = JSON.parse(raw);
          this.localBus.emit('event', event);
        } catch (err) {
          console.warn('[PubSub] Failed to parse Redis message:', err.message);
        }
      });

      this.mode = 'redis';
      console.log(`[PubSub] Connected to Redis channel "${CHANNEL}" as ${this.instanceId}`);
    } catch (err) {
      console.warn(`[PubSub] Redis unavailable (${err.message}); falling back to local bus`);
      this.mode = 'local';
      this.pub?.disconnect();
      this.sub?.disconnect();
      this.pub = null;
      this.sub = null;
    }
    return this.mode;
  }

  async publish(payload) {
    const envelope = {
      ...payload,
      _origin: this.instanceId,
      _ts: Date.now(),
    };

    if (this.mode === 'redis' && this.pub) {
      try {
        await this.pub.publish(CHANNEL, JSON.stringify(envelope));
        return;
      } catch (err) {
        console.warn('[PubSub] Redis publish failed, emitting locally:', err.message);
      }
    }
    this.localBus.emit('event', envelope);
  }

  subscribe(handler) {
    this.localBus.on('event', handler);
    return () => this.localBus.off('event', handler);
  }

  getClient() {
    return this.mode === 'redis' && this.pub ? this.pub : null;
  }

  getStatus() {
    return {
      mode: this.mode,
      connected: this.mode === 'redis' && this.pub?.status === 'ready',
      instanceId: this.instanceId,
      channel: CHANNEL,
    };
  }

  async close() {
    try {
      await this.sub?.quit();
      await this.pub?.quit();
    } catch {
      // ignore
    }
  }
}

export const pubsub = new PubSubBus();
