/**
 * Sliding-window rate limiter supporting both local in-memory mode
 * and distributed Redis sorted-set enforcement when Redis is connected.
 */
export class SlidingWindowRateLimiter {
  constructor({ maxRequests = 5, windowMs = 10000, prefix = 'rl' } = {}) {
    this.maxRequests = maxRequests;
    this.windowMs = windowMs;
    this.prefix = prefix;
    this.buckets = new Map();
    this.redisClient = null;
  }

  attachRedis(client) {
    this.redisClient = client;
  }

  check(key, now = Date.now()) {
    const k = String(key);
    const cutoff = now - this.windowMs;
    const timestamps = (this.buckets.get(k) || []).filter((ts) => ts > cutoff);

    if (timestamps.length >= this.maxRequests) {
      const oldest = timestamps[0];
      const retryAfterMs = Math.max(200, oldest + this.windowMs - now);
      this.buckets.set(k, timestamps);
      return {
        allowed: false,
        remaining: 0,
        limit: this.maxRequests,
        windowMs: this.windowMs,
        retryAfterMs,
        retryAfterSec: Math.ceil(retryAfterMs / 1000),
        backend: 'local',
      };
    }

    timestamps.push(now);
    this.buckets.set(k, timestamps);

    if (this.buckets.size > 5000) {
      for (const [entryKey, list] of this.buckets.entries()) {
        if (list.every((ts) => ts <= cutoff)) {
          this.buckets.delete(entryKey);
        }
      }
    }

    return {
      allowed: true,
      remaining: Math.max(0, this.maxRequests - timestamps.length),
      limit: this.maxRequests,
      windowMs: this.windowMs,
      retryAfterMs: 0,
      retryAfterSec: 0,
      backend: 'local',
    };
  }

  async checkDistributed(key, now = Date.now()) {
    if (!this.redisClient || this.redisClient.status !== 'ready') {
      return this.check(key, now);
    }

    const rKey = `${this.prefix}:${key}`;
    const cutoff = now - this.windowMs;
    const member = `${now}-${Math.random().toString(36).slice(2, 8)}`;

    try {
      const pipeline = this.redisClient.multi();
      pipeline.zremrangebyscore(rKey, 0, cutoff);
      pipeline.zcard(rKey);
      pipeline.zrange(rKey, 0, 0, 'WITHSCORES');
      const results = await pipeline.exec();
      const count = Number(results?.[1]?.[1] || 0);

      if (count >= this.maxRequests) {
        const oldestScore = Number(results?.[2]?.[1]?.[1] || now);
        const retryAfterMs = Math.max(200, oldestScore + this.windowMs - now);
        return {
          allowed: false,
          remaining: 0,
          limit: this.maxRequests,
          windowMs: this.windowMs,
          retryAfterMs,
          retryAfterSec: Math.ceil(retryAfterMs / 1000),
          backend: 'redis',
        };
      }

      const writePipe = this.redisClient.multi();
      writePipe.zadd(rKey, now, member);
      writePipe.pexpire(rKey, this.windowMs + 1000);
      await writePipe.exec();

      return {
        allowed: true,
        remaining: Math.max(0, this.maxRequests - count - 1),
        limit: this.maxRequests,
        windowMs: this.windowMs,
        retryAfterMs: 0,
        retryAfterSec: 0,
        backend: 'redis',
      };
    } catch {
      return this.check(key, now);
    }
  }

  reset(key) {
    if (key) this.buckets.delete(String(key));
    else this.buckets.clear();
  }
}

export const chatRateLimiter = new SlidingWindowRateLimiter({
  maxRequests: 5,
  windowMs: 10000,
  prefix: 'krikbuzz:rl:chat',
});

export const authRateLimiter = new SlidingWindowRateLimiter({
  maxRequests: 30,
  windowMs: 60000,
  prefix: 'krikbuzz:rl:auth',
});
