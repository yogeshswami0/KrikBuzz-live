import express from 'express';
import { store } from '../services/store.js';

const router = express.Router();

// Expose configured VAPID public key when present (never exposes private key!)
router.get('/vapid-public-key', (_req, res) => {
  res.json({
    configured: Boolean(process.env.VAPID_PUBLIC_KEY),
    publicKey: process.env.VAPID_PUBLIC_KEY || null,
  });
});

// Save Web Push subscription (browser Notification API also works immediately without VAPID)
router.post('/subscribe', async (req, res) => {
  try {
    const subscription = req.body?.subscription;
    if (!subscription || !subscription.endpoint) {
      return res.status(400).json({ error: 'Valid push subscription object is required.' });
    }
    await store.savePushSubscription(subscription);
    return res.status(201).json({ ok: true });
  } catch (err) {
    console.error('[Notifications] Subscribe error:', err);
    return res.status(500).json({ error: 'Failed to save push subscription.' });
  }
});

router.delete('/subscribe', async (req, res) => {
  try {
    const endpoint = req.body?.endpoint;
    if (!endpoint) {
      return res.status(400).json({ error: 'endpoint is required.' });
    }
    await store.removePushSubscription(endpoint);
    return res.json({ ok: true });
  } catch {
    return res.status(500).json({ error: 'Failed to remove push subscription.' });
  }
});

export default router;
