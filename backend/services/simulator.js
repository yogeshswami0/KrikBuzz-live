import { store } from './store.js';
import { pubsub } from './pubsub.js';
import { generateNextBall, buildMatchFactSheet, computeScorecard } from './cricketEngine.js';
import { scorePrediction, buildLeaderboard } from './predictionService.js';
import { generateBallCommentary, generateInningsSummary } from './aiService.js';
import { jobQueue } from './jobQueue.js';
import { telemetry } from './telemetry.js';

/**
 * Ball Simulator driving the always-live "demo" match (<= 3s interval, loops forever)
 * and powering admin-only POST /api/matches/:id/simulate.
 *
 * Uses per-match mutex + DB atomic unique index on (matchId, seq) + deduplicated
 * background job queue so AI latency or retries NEVER block the live ball feed.
 */
class MatchSimulator {
  constructor() {
    this.timer = null;
    this.intervalMs = Math.min(3000, Math.max(800, Number(process.env.SIMULATOR_INTERVAL_MS) || 2500));
    this.running = false;
    this.busy = new Map();
    this.lastBallAt = null;
  }

  start() {
    if (process.env.SIMULATOR_ENABLED === 'false') {
      console.log('[Simulator] Disabled via SIMULATOR_ENABLED=false');
      return;
    }
    if (this.timer) return;
    this.running = true;
    console.log(`[Simulator] Started always-live "demo" match (${this.intervalMs}ms/ball)`);
    telemetry.recordEvent('simulator', `Started demo simulator (${this.intervalMs}ms/ball)`, 'demo');

    setTimeout(() => {
      this.ensureDemoWarm().catch((err) => {
        console.error('[Simulator] Warm error:', err.message);
        telemetry.recordError('simulator:warm', err.message);
      });
    }, 300);

    this._scheduleLoop();
  }

  _scheduleLoop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = setInterval(async () => {
      if (!this.running) return;
      try {
        const demo = await store.getMatchById('demo');
        if (!demo || demo.isPaused) return;
        await this.stepMatch('demo');
      } catch (err) {
        console.error('[Simulator] Tick error:', err.message);
        telemetry.recordError('simulator:tick', err.message);
      }
    }, this.intervalMs);
  }

  async ensureDemoWarm() {
    const balls = await store.getBallsSince('demo', 0);
    if (balls.length === 0) {
      await this.stepMatch('demo');
    }
  }

  setIntervalMs(ms) {
    const clamped = Math.min(5000, Math.max(500, Math.floor(Number(ms) || 2500)));
    this.intervalMs = clamped;
    if (this.timer) {
      this._scheduleLoop();
    }
    telemetry.recordEvent('simulator', `Interval updated to ${clamped}ms`, 'demo');
    return clamped;
  }

  stop() {
    this.running = false;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  async stepMatch(matchId, options = {}) {
    const prevLock = this.busy.get(matchId) || Promise.resolve();
    let release;
    const lockPromise = new Promise((res) => {
      release = res;
    });
    this.busy.set(matchId, prevLock.then(() => lockPromise));
    await prevLock;

    try {
      const match = await store.getMatchById(matchId);
      if (!match) {
        throw new Error(`Match "${matchId}" not found`);
      }

      const cycleBalls = await store.getBallsForCycle(matchId, match.cycle || 1);
      const gen = generateNextBall(match, cycleBalls, {
        forcedOutcome: options.outcome || null,
        allowRestart: Boolean(options.allowRestart || match.loopForever),
      });

      if (!gen.ball) {
        return { ball: null, matchCompleted: true, match };
      }

      if (gen.restartedCycle) {
        await store.updateMatch(matchId, { cycle: gen.nextCycle, currentInnings: 1, status: 'live' });
        telemetry.recordEvent('new_cycle', `Match looped to cycle #${gen.nextCycle}`, matchId);
        await pubsub.publish({
          type: 'new_cycle',
          matchId,
          cycle: gen.nextCycle,
          message: `New match started! Cycle #${gen.nextCycle} is live.`,
        });
      }

      // Atomic retry in case a concurrent node incremented seq simultaneously
      let savedBall = null;
      let candidateBall = gen.ball;
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          savedBall = await store.addBall(candidateBall);
          break;
        } catch (err) {
          if (err.code === 11000 && attempt < 2) {
            const nextSeq = await store.allocateNextSeq(matchId);
            candidateBall = { ...candidateBall, seq: nextSeq || candidateBall.seq + 1 };
            continue;
          }
          throw err;
        }
      }

      this.lastBallAt = new Date().toISOString();
      telemetry.recordEvent(
        savedBall.isWicket ? 'wicket' : 'ball',
        `seq #${savedBall.seq} (${savedBall.ballNumber}): ${savedBall.batter} ${savedBall.label} vs ${savedBall.bowler}`,
        matchId
      );

      // 1) IMMEDIATELY fan-out ball via WebSocket/Redis (NEVER blocked by AI!)
      await pubsub.publish({
        ...savedBall,
        type: 'ball',
      });

      // 2) Enqueue deduplicated async M6(a) commentary job (retries w/ exponential backoff)
      jobQueue.enqueue({
        jobId: `commentary:${savedBall.matchId}:${savedBall.seq}`,
        type: 'commentary',
        fn: () => this._generateAndBroadcastCommentary(savedBall),
      });

      // 3) Enqueue idempotent prediction scoring job when an over finishes (M4)
      if (gen.overCompleted && gen.completedOver) {
        const overSummary = gen.afterInn?.overSummaries.find((o) => o.over === gen.completedOver.over);
        const actualRuns = overSummary ? overSummary.runs : 0;
        const { cycle, innings, over } = gen.completedOver;
        jobQueue.enqueue({
          jobId: `score_over:${matchId}:${cycle}:${innings}:${over}`,
          type: 'score_over',
          fn: () => this._scoreOverPredictions(matchId, cycle, innings, over, actualRuns),
        });
      }

      // 4) Enqueue deduplicated G2 AI innings summary job (3 highlights)
      if (gen.inningsEnded && gen.completedInnings) {
        const { cycle, innings, detail } = gen.completedInnings;
        const updatedBalls = await store.getBallsForCycle(matchId, gen.nextCycle);
        const freshMatch = await store.getMatchById(matchId);
        jobQueue.enqueue({
          jobId: `summary:${matchId}:${cycle}:${innings}`,
          type: 'innings_summary',
          fn: () => this._generateAndBroadcastSummary(freshMatch, detail, updatedBalls),
        });
      }

      if (gen.matchCompleted && !match.loopForever) {
        await store.updateMatch(matchId, { status: 'completed', isPaused: true });
        telemetry.recordEvent('match_complete', `Completed: ${gen.afterScorecard?.resultText || 'Final'}`, matchId);
      }

      return {
        ball: savedBall,
        scorecard: gen.afterScorecard,
        overCompleted: gen.overCompleted,
        inningsEnded: gen.inningsEnded,
        matchCompleted: gen.matchCompleted,
      };
    } finally {
      release();
    }
  }

  async _generateAndBroadcastCommentary(ball) {
    const { commentary, source } = await generateBallCommentary(ball);
    await store.updateBallCommentary(ball.matchId, ball.seq, commentary, source);
    await pubsub.publish({
      type: 'commentary',
      matchId: ball.matchId,
      seq: ball.seq,
      commentary,
      source,
    });
  }

  async _scoreOverPredictions(matchId, cycle, innings, over, actualRuns) {
    const pending = await store.getPredictions(matchId, { cycle, innings, over, scored: false });
    if (pending.length === 0) return;

    let scoredCount = 0;
    let lastActualBucket = null;
    for (const pred of pending) {
      const { actualBucket, points } = scorePrediction(pred.bucket, actualRuns);
      lastActualBucket = actualBucket;
      // Strictly idempotent atomic update: returns null if another worker already scored this row
      const updated = await store.scorePredictionRecordAtomic(pred.id, { actualRuns, actualBucket, points });
      if (updated) scoredCount += 1;
    }

    if (scoredCount === 0) return;

    const allPreds = await store.getPredictions(matchId);
    const leaderboard = buildLeaderboard(allPreds);
    telemetry.recordEvent('prediction_scored', `Scored ${scoredCount} picks for Inn ${innings} Ov ${over} (${actualRuns} runs)`, matchId);

    await pubsub.publish({
      type: 'prediction_scored',
      matchId,
      cycle,
      innings,
      over,
      actualRuns,
      actualBucket: lastActualBucket,
      scoredCount,
    });
    await pubsub.publish({
      type: 'leaderboard',
      matchId,
      leaderboard,
    });
  }

  async _generateAndBroadcastSummary(match, inningsDetail, cycleBalls) {
    if (!match || !inningsDetail) return;
    const factSheet = buildMatchFactSheet(match, cycleBalls);
    const summary = await generateInningsSummary(inningsDetail, factSheet);
    await store.appendInningsSummary(match.id, summary);
    telemetry.recordEvent('innings_summary', `Generated 3 highlights for Inn ${inningsDetail.innings}`, match.id);
    await pubsub.publish({
      type: 'innings_summary',
      matchId: match.id,
      summary,
    });
  }

  async getMatchSnapshot(matchId) {
    const match = await store.getMatchById(matchId);
    if (!match) return null;
    const balls = await store.getBallsForCycle(matchId, match.cycle || 1);
    return {
      match,
      scorecard: computeScorecard(match, balls),
    };
  }

  getStatus() {
    return {
      running: this.running,
      intervalMs: this.intervalMs,
      lastBallAt: this.lastBallAt,
    };
  }
}

export const simulator = new MatchSimulator();
