import express from 'express';
import { store } from '../services/store.js';
import { pubsub } from '../services/pubsub.js';
import { auth, optionalAuth, requireAdmin } from '../middleware/auth.js';
import { computeScorecard, buildMatchFactSheet } from '../services/cricketEngine.js';
import { isValidBucket, isPredictionLocked, buildLeaderboard, BUCKETS } from '../services/predictionService.js';
import { chatRateLimiter } from '../services/rateLimiter.js';
import { moderateChatMessage, checkAbuseGuardrail, answerMatchQuestion } from '../services/aiService.js';
import { simulator } from '../services/simulator.js';
import { wsHub } from '../services/wsHub.js';
import { telemetry } from '../services/telemetry.js';

const router = express.Router();

// GET /api/matches
router.get('/', async (_req, res) => {
  try {
    const matches = await store.getMatches();
    const enriched = await Promise.all(
      matches.map(async (m) => {
        const cycleBalls = await store.getBallsForCycle(m.id, m.cycle || 1);
        const scorecard = computeScorecard(m, cycleBalls);
        return {
          id: m.id,
          title: m.title,
          subtitle: m.subtitle,
          venue: m.venue,
          format: m.format,
          totalOvers: m.totalOvers,
          status: scorecard.status,
          teamA: m.teamA,
          teamB: m.teamB,
          cycle: m.cycle || 1,
          currentInnings: scorecard.currentInnings,
          lastSeq: Math.max(m.lastSeq || 0, scorecard.lastSeq || 0),
          isPaused: Boolean(m.isPaused),
          loopForever: Boolean(m.loopForever),
          connectedFans: wsHub.getClientCount(m.id),
          scorecard: {
            innings: scorecard.innings,
            battingTeam: scorecard.battingTeam,
            battingShort: scorecard.battingShort,
            bowlingTeam: scorecard.bowlingTeam,
            bowlingShort: scorecard.bowlingShort,
            runs: scorecard.runs,
            wickets: scorecard.wickets,
            overs: scorecard.overs,
            runRate: scorecard.runRate,
            target: scorecard.target,
            runsNeeded: scorecard.runsNeeded,
            ballsRemaining: scorecard.ballsRemaining,
            requiredRunRate: scorecard.requiredRunRate,
            resultText: scorecard.resultText,
          },
          inningsSummaries: (m.inningsSummaries || []).slice(-4),
        };
      })
    );
    return res.json({ matches: enriched });
  } catch (err) {
    console.error('[Matches] List error:', err);
    return res.status(500).json({ error: 'Failed to load matches.' });
  }
});

// GET /api/matches/:id
router.get('/:id', async (req, res) => {
  try {
    const match = await store.getMatchById(req.params.id);
    if (!match) {
      return res.status(404).json({ error: `Match "${req.params.id}" not found.` });
    }
    const cycleBalls = await store.getBallsForCycle(match.id, match.cycle || 1);
    const scorecard = computeScorecard(match, cycleBalls);
    return res.json({
      match: {
        ...match,
        connectedFans: wsHub.getClientCount(match.id),
        simulatorIntervalMs: simulator.getStatus().intervalMs,
      },
      scorecard,
      lastSeq: Math.max(match.lastSeq || 0, scorecard.lastSeq || 0),
    });
  } catch (err) {
    console.error('[Matches] Detail error:', err);
    return res.status(500).json({ error: 'Failed to load match details.' });
  }
});

// GET /api/matches/:id/stats — detailed computed match & player statistics
router.get('/:id/stats', async (req, res) => {
  try {
    const match = await store.getMatchById(req.params.id);
    if (!match) {
      return res.status(404).json({ error: `Match "${req.params.id}" not found.` });
    }
    const cycleBalls = await store.getBallsForCycle(match.id, match.cycle || 1);
    const factSheet = buildMatchFactSheet(match, cycleBalls);
    return res.json({ matchId: match.id, stats: factSheet });
  } catch (err) {
    console.error('[Matches] Stats error:', err);
    return res.status(500).json({ error: 'Failed to compute match statistics.' });
  }
});

// GET /api/matches/:id/balls?since=<seq>
router.get('/:id/balls', async (req, res) => {
  try {
    const match = await store.getMatchById(req.params.id);
    if (!match) {
      return res.status(404).json({ error: `Match "${req.params.id}" not found.` });
    }
    const rawSince = req.query.since;
    const since = rawSince !== undefined && rawSince !== '' ? Number(rawSince) : 0;
    if (!Number.isFinite(since) || since < 0) {
      return res.status(400).json({ error: 'Query parameter "since" must be a non-negative integer.' });
    }
    const balls = await store.getBallsSince(match.id, Math.floor(since));
    return res.json({
      matchId: match.id,
      since: Math.floor(since),
      count: balls.length,
      lastSeq: balls.length > 0 ? balls[balls.length - 1].seq : Math.max(match.lastSeq || 0, Math.floor(since)),
      balls,
    });
  } catch (err) {
    console.error('[Matches] Balls error:', err);
    return res.status(500).json({ error: 'Failed to fetch ball-by-ball feed.' });
  }
});

// POST /api/matches/:id/predictions { innings, over, bucket }
router.post('/:id/predictions', auth, async (req, res) => {
  try {
    const match = await store.getMatchById(req.params.id);
    if (!match) {
      return res.status(404).json({ error: `Match "${req.params.id}" not found.` });
    }

    const { innings, over, bucket } = req.body || {};
    const innNum = Number(innings);
    const ovNum = Number(over);
    const cleanBucket = String(bucket || '').trim();

    if (![1, 2].includes(innNum)) {
      return res.status(400).json({ error: 'innings must be 1 or 2.' });
    }
    if (!Number.isInteger(ovNum) || ovNum < 1 || ovNum > (match.totalOvers || 20)) {
      return res.status(400).json({
        error: `over must be an integer between 1 and ${match.totalOvers || 20}.`,
      });
    }
    if (!isValidBucket(cleanBucket)) {
      return res.status(400).json({
        error: `Invalid bucket. Allowed values: ${BUCKETS.join(', ')}.`,
      });
    }

    const cycle = match.cycle || 1;
    const cycleBalls = await store.getBallsForCycle(match.id, cycle);
    const scorecard = computeScorecard(match, cycleBalls);

    // M4: Locked when the over starts
    if (isPredictionLocked(scorecard, cycleBalls, innNum, ovNum)) {
      return res.status(409).json({
        error: `Predictions for innings ${innNum}, over ${ovNum} are locked because the over has already started.`,
        locked: true,
      });
    }

    const prediction = await store.createPrediction({
      matchId: match.id,
      cycle,
      userId: req.user.id,
      userName: req.user.name,
      innings: innNum,
      over: ovNum,
      bucket: cleanBucket,
    });

    const allPreds = await store.getPredictions(match.id);
    const leaderboard = buildLeaderboard(allPreds);
    await pubsub.publish({
      type: 'leaderboard',
      matchId: match.id,
      leaderboard,
    });

    return res.status(201).json({ prediction });
  } catch (err) {
    if (err.code === 11000) {
      return res.status(409).json({
        error: 'You have already submitted a prediction for this over.',
        duplicate: true,
      });
    }
    console.error('[Predictions] Submit error:', err);
    return res.status(500).json({ error: 'Failed to submit prediction.' });
  }
});

// GET /api/matches/:id/predictions/me
router.get('/:id/predictions/me', auth, async (req, res) => {
  try {
    const match = await store.getMatchById(req.params.id);
    if (!match) {
      return res.status(404).json({ error: `Match "${req.params.id}" not found.` });
    }
    const predictions = await store.getPredictions(match.id, { userId: req.user.id });
    return res.json({ predictions });
  } catch (err) {
    console.error('[Predictions] Fetch mine error:', err);
    return res.status(500).json({ error: 'Failed to load your predictions.' });
  }
});

// GET /api/matches/:id/leaderboard?page=1&limit=20
router.get('/:id/leaderboard', optionalAuth, async (req, res) => {
  try {
    const match = await store.getMatchById(req.params.id);
    if (!match) {
      return res.status(404).json({ error: `Match "${req.params.id}" not found.` });
    }
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 50));

    const predictions = await store.getPredictions(match.id);
    const full = buildLeaderboard(predictions);
    const total = full.length;
    const slice = full.slice((page - 1) * limit, page * limit);
    const myRank = req.user ? full.find((r) => String(r.userId) === String(req.user.id)) || null : null;

    return res.json({
      matchId: match.id,
      leaderboard: slice,
      top3: full.slice(0, 3),
      myRank,
      pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
    });
  } catch (err) {
    console.error('[Leaderboard] Error:', err);
    return res.status(500).json({ error: 'Failed to load leaderboard.' });
  }
});

// GET /api/matches/:id/chat?limit=50
router.get('/:id/chat', async (req, res) => {
  try {
    const match = await store.getMatchById(req.params.id);
    if (!match) {
      return res.status(404).json({ error: `Match "${req.params.id}" not found.` });
    }
    const messages = await store.getChatMessages(match.id, req.query.limit || 50);
    return res.json({ matchId: match.id, messages });
  } catch (err) {
    console.error('[Chat] Fetch error:', err);
    return res.status(500).json({ error: 'Failed to load chat history.' });
  }
});

// POST /api/matches/:id/chat { text }
router.post('/:id/chat', auth, async (req, res) => {
  try {
    const match = await store.getMatchById(req.params.id);
    if (!match) {
      return res.status(404).json({ error: `Match "${req.params.id}" not found.` });
    }

    const text = String(req.body?.text || '').trim();
    if (!text) {
      return res.status(400).json({ error: 'Message text cannot be empty.' });
    }
    if (text.length > 300) {
      return res.status(400).json({ error: 'Message must be 300 characters or fewer.' });
    }

    // M5: Fast deterministic guardrail runs first (0ms) so obvious abuse returns 422
    // immediately without consuming a clean-message rate-limit slot.
    const guard = checkAbuseGuardrail(text);
    if (guard.flagged) {
      telemetry.recordChatBlocked(guard.reason);
      return res.status(422).json({
        error: `Message blocked by AI moderation: ${guard.reason}`,
        reason: guard.reason,
        flagged: true,
        source: guard.source,
      });
    }

    // M5: Distributed (Redis) or local sliding-window rate limit (5 messages per 10s per user).
    // Checked BEFORE the async LLM secondary check so slow LLM latency never weakens 5/10s enforcement.
    const rate = await chatRateLimiter.checkDistributed(`${req.user.id}:${match.id}`);
    res.setHeader('X-RateLimit-Limit', String(rate.limit));
    res.setHeader('X-RateLimit-Remaining', String(rate.remaining));
    if (!rate.allowed) {
      telemetry.recordChatRateLimited();
      res.setHeader('Retry-After', String(rate.retryAfterSec));
      return res.status(429).json({
        error: `Rate limit exceeded: max 5 messages per 10 seconds. Try again in ${rate.retryAfterSec}s.`,
        retryAfterMs: rate.retryAfterMs,
        retryAfterSec: rate.retryAfterSec,
      });
    }

    // M5: Secondary LLM moderation (blocks subtle abuse with HTTP 422 before saving/broadcasting)
    const mod = await moderateChatMessage(text);
    if (mod.flagged) {
      telemetry.recordChatBlocked(mod.reason);
      return res.status(422).json({
        error: `Message blocked by AI moderation: ${mod.reason}`,
        reason: mod.reason,
        flagged: true,
        source: mod.source,
      });
    }

    const message = await store.addChatMessage({
      matchId: match.id,
      userId: req.user.id,
      userName: req.user.name,
      role: req.user.role,
      text,
    });

    telemetry.recordChatAllowed();

    await pubsub.publish({
      type: 'chat',
      matchId: match.id,
      message,
    });

    return res.status(201).json({ message });
  } catch (err) {
    console.error('[Chat] Send error:', err);
    telemetry.recordError('chat:send', err.message);
    return res.status(500).json({ error: 'Failed to send chat message.' });
  }
});

// DELETE /api/matches/:id/chat/:msgId (ADMIN MODERATION)
router.delete('/:id/chat/:msgId', auth, requireAdmin, async (req, res) => {
  try {
    const deleted = await store.deleteChatMessage(req.params.id, req.params.msgId);
    if (!deleted) {
      return res.status(404).json({ error: 'Chat message not found.' });
    }
    telemetry.recordChatDeleted();
    await pubsub.publish({
      type: 'chat_deleted',
      matchId: req.params.id,
      messageId: req.params.msgId,
    });
    return res.json({ ok: true, messageId: req.params.msgId });
  } catch (err) {
    console.error('[Chat] Admin delete error:', err);
    return res.status(500).json({ error: 'Failed to delete chat message.' });
  }
});

// POST /api/matches/:id/ask { question }
router.post('/:id/ask', optionalAuth, async (req, res) => {
  try {
    const match = await store.getMatchById(req.params.id);
    if (!match) {
      return res.status(404).json({ error: `Match "${req.params.id}" not found.` });
    }
    const question = String(req.body?.question || '').trim();
    if (!question) {
      return res.status(400).json({ error: 'Please provide a question.' });
    }
    if (question.length > 400) {
      return res.status(400).json({ error: 'Question must be 400 characters or fewer.' });
    }

    const cycleBalls = await store.getBallsForCycle(match.id, match.cycle || 1);
    const factSheet = buildMatchFactSheet(match, cycleBalls);
    const result = await answerMatchQuestion(question, factSheet);

    return res.json({
      matchId: match.id,
      question,
      answer: result.answer,
      grounded: Boolean(result.grounded),
      refused: Boolean(result.refused),
      factsUsed: result.factsUsed || [],
      source: result.source || 'deterministic',
    });
  } catch (err) {
    console.error('[Ask] Error:', err);
    telemetry.recordError('ask', err.message);
    return res.status(500).json({ error: 'Failed to answer match question.' });
  }
});

// POST /api/matches/:id/simulate (ADMIN ONLY)
router.post('/:id/simulate', auth, requireAdmin, async (req, res) => {
  try {
    const match = await store.getMatchById(req.params.id);
    if (!match) {
      return res.status(404).json({ error: `Match "${req.params.id}" not found.` });
    }

    const { action, outcome, count = 1, intervalMs } = req.body || {};

    if (action === 'pause') {
      const updated = await store.updateMatch(match.id, { isPaused: true });
      telemetry.recordEvent('simulator', `Paused by ${req.user.name}`, match.id);
      await pubsub.publish({ type: 'simulator_state', matchId: match.id, isPaused: true, intervalMs: simulator.getStatus().intervalMs });
      return res.json({ status: 'paused', match: updated });
    }
    if (action === 'resume' || action === 'start') {
      const updated = await store.updateMatch(match.id, { isPaused: false, status: 'live' });
      telemetry.recordEvent('simulator', `Resumed by ${req.user.name}`, match.id);
      await pubsub.publish({ type: 'simulator_state', matchId: match.id, isPaused: false, intervalMs: simulator.getStatus().intervalMs });
      return res.json({ status: 'running', match: updated });
    }
    if (action === 'set_interval') {
      const applied = simulator.setIntervalMs(intervalMs);
      await pubsub.publish({ type: 'simulator_state', matchId: match.id, isPaused: Boolean(match.isPaused), intervalMs: applied });
      return res.json({ status: 'updated', intervalMs: applied });
    }
    if (action === 'reset') {
      const nextCycle = (match.cycle || 1) + 1;
      const updated = await store.updateMatch(match.id, { cycle: nextCycle, currentInnings: 1, status: 'live', isPaused: false });
      telemetry.recordEvent('simulator', `Reset to Cycle #${nextCycle} by ${req.user.name}`, match.id);
      await pubsub.publish({
        type: 'new_cycle',
        matchId: match.id,
        cycle: nextCycle,
        message: `Admin started a fresh match (Cycle #${nextCycle}).`,
      });
      const first = await simulator.stepMatch(match.id, { allowRestart: true });
      return res.json({ status: 'reset', cycle: nextCycle, match: updated, ball: first.ball, scorecard: first.scorecard });
    }

    const steps = Math.min(60, Math.max(1, Math.floor(Number(count) || 1)));
    const simulatedBalls = [];
    let lastResult = null;
    for (let i = 0; i < steps; i++) {
      lastResult = await simulator.stepMatch(match.id, {
        outcome: steps === 1 ? outcome : null,
        allowRestart: true,
      });
      if (lastResult?.ball) {
        simulatedBalls.push(lastResult.ball);
      }
    }

    return res.json({
      ball: lastResult?.ball || null,
      balls: simulatedBalls,
      scorecard: lastResult?.scorecard || null,
      lastSeq: lastResult?.ball?.seq || match.lastSeq || 0,
      overCompleted: Boolean(lastResult?.overCompleted),
      inningsEnded: Boolean(lastResult?.inningsEnded),
    });
  } catch (err) {
    console.error('[Simulate] Error:', err);
    telemetry.recordError('simulate', err.message);
    return res.status(500).json({ error: 'Simulation step failed.' });
  }
});

export default router;
