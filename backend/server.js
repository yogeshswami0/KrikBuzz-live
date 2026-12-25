import express from 'express';
import http from 'http';
import cors from 'cors';
import dotenv from 'dotenv';
import { store } from './services/store.js';
import { pubsub } from './services/pubsub.js';
import { wsHub } from './services/wsHub.js';
import { simulator } from './services/simulator.js';
import { chatRateLimiter, authRateLimiter } from './services/rateLimiter.js';
import { configureTokenRevocationStore, optionalAuth } from './middleware/auth.js';
import { buildLeaderboard } from './services/predictionService.js';
import { telemetry } from './services/telemetry.js';
import authRoutes from './routes/authRoutes.js';
import matchRoutes from './routes/matchRoutes.js';
import notificationRoutes from './routes/notificationRoutes.js';
import adminRoutes from './routes/adminRoutes.js';

dotenv.config();

const PORT = Number(process.env.PORT) || 5000;
const INSTANCE_ID = process.env.INSTANCE_ID || `instance-${PORT}`;

export function createApp() {
  const app = express();

  app.use(
    cors({
      origin: '*',
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization'],
    })
  );
  app.use(express.json({ limit: '2mb' }));

  app.use((_req, res, next) => {
    res.setHeader('X-Instance-Id', INSTANCE_ID);
    next();
  });

  // Required contract: GET /api/health -> { "status": "ok", ... }
  app.get('/api/health', async (_req, res) => {
    const demo = await store.getMatchById('demo').catch(() => null);
    res.json({
      status: 'ok',
      service: 'krikbuzz-live',
      instanceId: INSTANCE_ID,
      storage: store.getStatus().mode,
      pubsub: pubsub.getStatus().mode,
      connectedFans: wsHub.getClientCount(),
      demoLastSeq: demo?.lastSeq || 0,
      simulatorRunning: simulator.getStatus().running,
      uptimeSec: Math.round(process.uptime()),
    });
  });

  // Global cross-match leaderboard with pagination & user rank
  app.get('/api/leaderboard', optionalAuth, async (req, res) => {
    try {
      const page = Math.max(1, Number(req.query.page) || 1);
      const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 50));
      const allPreds = await store.getAllPredictions();
      const full = buildLeaderboard(allPreds);
      const total = full.length;
      const slice = full.slice((page - 1) * limit, page * limit);
      const myRank = req.user ? full.find((r) => String(r.userId) === String(req.user.id)) || null : null;
      return res.json({
        scope: 'global',
        leaderboard: slice,
        top3: full.slice(0, 3),
        myRank,
        pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
      });
    } catch (err) {
      telemetry.recordError('leaderboard:global', err.message);
      return res.status(500).json({ error: 'Failed to load global leaderboard.' });
    }
  });

  app.use('/api/auth', authRoutes);
  app.use('/api/matches', matchRoutes);
  app.use('/api/notifications', notificationRoutes);
  app.use('/api/admin', adminRoutes);

  app.use('/api/*', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  app.use((err, _req, res, _next) => {
    console.error('[Server] Unhandled error:', err);
    telemetry.recordError('express', err.message);
    res.status(500).json({ error: 'Internal server error.' });
  });

  return app;
}

export async function startServer({ port = PORT } = {}) {
  await store.init();
  await pubsub.init();

  // Share connected Redis client for distributed rate limiting & JWT revocation when available
  const redisClient = pubsub.getClient();
  if (redisClient) {
    chatRateLimiter.attachRedis(redisClient);
    authRateLimiter.attachRedis(redisClient);
    configureTokenRevocationStore({
      check: async (token) => Boolean(await redisClient.get(`krikbuzz:revoked:${token.slice(-32)}`)),
      revoke: async (token, ttlSec) => {
        await redisClient.set(`krikbuzz:revoked:${token.slice(-32)}`, '1', 'EX', ttlSec);
      },
    });
  }

  const app = createApp();
  const server = http.createServer(app);
  wsHub.attach(server);

  await new Promise((resolve) => server.listen(port, '0.0.0.0', resolve));
  console.log(`[Krikbuzz Live] API + WS listening on http://0.0.0.0:${port} (ws://0.0.0.0:${port}/ws)`);

  simulator.start();

  const shutdown = async () => {
    console.log('\n[Krikbuzz Live] Shutting down gracefully...');
    simulator.stop();
    wsHub.close();
    await pubsub.close();
    await store.close();
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 2000).unref();
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  return { app, server };
}

const isMain = process.argv[1] && process.argv[1].endsWith('server.js');
if (isMain) {
  startServer().catch((err) => {
    console.error('[Krikbuzz Live] Failed to start server:', err);
    process.exit(1);
  });
}
