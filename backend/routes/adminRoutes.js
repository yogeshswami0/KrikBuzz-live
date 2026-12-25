import express from 'express';
import { auth, requireAdmin } from '../middleware/auth.js';
import { store } from '../services/store.js';
import { pubsub } from '../services/pubsub.js';
import { wsHub } from '../services/wsHub.js';
import { simulator } from '../services/simulator.js';
import { jobQueue } from '../services/jobQueue.js';
import { telemetry } from '../services/telemetry.js';

const router = express.Router();

// GET /api/admin/metrics — Admin-only system telemetry dashboard (no secrets exposed!)
router.get('/metrics', auth, requireAdmin, async (_req, res) => {
  try {
    const [demo, predStats, dbCounts] = await Promise.all([
      store.getMatchById('demo'),
      store.getPredictionStats(),
      store.getStatsSummary(),
    ]);
    const mem = process.memoryUsage();
    const tel = telemetry.getSnapshot();

    return res.json({
      timestamp: new Date().toISOString(),
      instance: {
        id: pubsub.getStatus().instanceId,
        uptimeSec: Math.round(process.uptime()),
        nodeVersion: process.version,
        memoryRssMb: Number((mem.rss / 1024 / 1024).toFixed(1)),
        heapUsedMb: Number((mem.heapUsed / 1024 / 1024).toFixed(1)),
      },
      storage: {
        mode: store.getStatus().mode,
        healthy: true,
        counts: dbCounts,
      },
      redis: pubsub.getStatus(),
      simulator: {
        ...simulator.getStatus(),
        activeMatchId: 'demo',
        demoPaused: Boolean(demo?.isPaused),
        demoCycle: demo?.cycle || 1,
        demoLastSeq: demo?.lastSeq || 0,
      },
      websocket: wsHub.getMetrics(),
      jobs: jobQueue.getMetrics(),
      predictions: predStats,
      chat: tel.chatStats,
      recentEvents: tel.recentEvents,
      errorLogs: tel.errorLogs,
    });
  } catch (err) {
    console.error('[Admin] Metrics error:', err);
    return res.status(500).json({ error: 'Failed to load admin metrics.' });
  }
});

export default router;
