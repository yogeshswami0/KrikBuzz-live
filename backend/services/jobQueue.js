import { telemetry } from './telemetry.js';

/**
 * Resilient Background Job Queue (BullMQ-style semantics):
 *  - Deduplicates jobs by `jobId` (prevents duplicate commentary, scoring, or summaries)
 *  - Never blocks the live ball WebSocket fan-out
 *  - Retries failed jobs with exponential backoff
 *  - Tracks live metrics (queued, active, completed, failed, retried, recentFailures)
 *
 * For multi-node distributed queues in production, BullMQ workers can bind to the
 * same Redis instance (`REDIS_URL`).
 */
export class BackgroundJobQueue {
  constructor({ maxConcurrency = 4, defaultRetries = 3, baseDelayMs = 400 } = {}) {
    this.maxConcurrency = maxConcurrency;
    this.defaultRetries = defaultRetries;
    this.baseDelayMs = baseDelayMs;
    this.pending = [];
    this.seenJobIds = new Map(); // jobId -> status ('queued'|'active'|'done')
    this.activeCount = 0;
    this.metrics = {
      enqueued: 0,
      completed: 0,
      failed: 0,
      retried: 0,
      deduplicated: 0,
      recentFailures: [],
    };
  }

  enqueue({ jobId, type, fn, maxRetries = this.defaultRetries }) {
    if (jobId && this.seenJobIds.has(jobId)) {
      this.metrics.deduplicated += 1;
      return { accepted: false, reason: 'duplicate', jobId };
    }

    const job = {
      jobId: jobId || `${type}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      type: type || 'generic',
      fn,
      attempts: 0,
      maxRetries,
      enqueuedAt: Date.now(),
    };

    if (jobId) this.seenJobIds.set(jobId, 'queued');
    this.pending.push(job);
    this.metrics.enqueued += 1;

    // Trim seenJobIds map to prevent unbounded memory growth
    if (this.seenJobIds.size > 5000) {
      const oldest = this.seenJobIds.keys().next().value;
      if (oldest && this.seenJobIds.get(oldest) === 'done') {
        this.seenJobIds.delete(oldest);
      }
    }

    this._drain();
    return { accepted: true, jobId: job.jobId };
  }

  _drain() {
    while (this.activeCount < this.maxConcurrency && this.pending.length > 0) {
      const job = this.pending.shift();
      this._runJob(job);
    }
  }

  async _runJob(job) {
    this.activeCount += 1;
    this.seenJobIds.set(job.jobId, 'active');
    job.attempts += 1;

    try {
      await job.fn();
      this.metrics.completed += 1;
      this.seenJobIds.set(job.jobId, 'done');
    } catch (err) {
      const message = err?.message || 'Job execution failed';
      if (job.attempts <= job.maxRetries) {
        this.metrics.retried += 1;
        const delay = this.baseDelayMs * Math.pow(2, job.attempts - 1);
        setTimeout(() => {
          this.pending.push(job);
          this._drain();
        }, delay).unref?.();
      } else {
        this.metrics.failed += 1;
        this.seenJobIds.delete(job.jobId);
        this.metrics.recentFailures.unshift({
          jobId: job.jobId,
          type: job.type,
          attempts: job.attempts,
          error: message.slice(0, 180),
          timestamp: new Date().toISOString(),
        });
        if (this.metrics.recentFailures.length > 20) {
          this.metrics.recentFailures.length = 20;
        }
        telemetry.recordError(`job:${job.type}`, `${job.jobId} failed after ${job.attempts} attempts: ${message}`);
      }
    } finally {
      this.activeCount -= 1;
      this._drain();
    }
  }

  getMetrics() {
    return {
      queued: this.pending.length,
      active: this.activeCount,
      enqueued: this.metrics.enqueued,
      completed: this.metrics.completed,
      failed: this.metrics.failed,
      retried: this.metrics.retried,
      deduplicated: this.metrics.deduplicated,
      recentFailures: [...this.metrics.recentFailures],
    };
  }
}

export const jobQueue = new BackgroundJobQueue({
  maxConcurrency: 6,
  defaultRetries: 2,
  baseDelayMs: 350,
});
