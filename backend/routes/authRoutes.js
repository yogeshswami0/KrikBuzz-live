import crypto from 'node:crypto';
import express from 'express';
import bcrypt from 'bcryptjs';
import { store } from '../services/store.js';
import { auth, signToken, revokeToken } from '../middleware/auth.js';
import { authRateLimiter } from '../services/rateLimiter.js';
import { buildLeaderboard } from '../services/predictionService.js';

const safeEqual = (a, b) => {
  const bufA = Buffer.from(String(a || ''));
  const bufB = Buffer.from(String(b || ''));
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
};

const router = express.Router();

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const applyAuthRateLimit = async (req, res, next) => {
  const key = req.ip || req.headers['x-forwarded-for'] || 'unknown';
  const rate = await authRateLimiter.checkDistributed(key);
  res.setHeader('X-RateLimit-Limit', String(rate.limit));
  res.setHeader('X-RateLimit-Remaining', String(rate.remaining));
  if (!rate.allowed) {
    res.setHeader('Retry-After', String(rate.retryAfterSec));
    return res.status(429).json({
      error: `Too many authentication attempts. Please retry in ${rate.retryAfterSec}s.`,
    });
  }
  return next();
};

// POST /api/auth/signup { email, password, name }
router.post('/signup', applyAuthRateLimit, async (req, res) => {
  try {
    const { email, password, name, adminCode } = req.body || {};
    const cleanEmail = String(email || '').trim().toLowerCase();
    const cleanName = String(name || '').trim();
    const rawPassword = String(password || '');
    const cleanAdminCode = adminCode !== undefined ? String(adminCode).trim() : '';

    if (!cleanName || cleanName.length < 2 || cleanName.length > 80) {
      return res.status(400).json({ error: 'Name is required (2–80 characters).' });
    }
    if (!EMAIL_RE.test(cleanEmail)) {
      return res.status(400).json({ error: 'Please provide a valid email address.' });
    }
    if (rawPassword.length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters.' });
    }

    // Server-side role assignment:
    // - Without an adminCode, public signup ALWAYS assigns 'fan' (even if client sends role: 'admin')
    // - With an adminCode, verify against server-only ADMIN_INVITE_CODE using constant-time compare
    let assignedRole = 'fan';
    if (cleanAdminCode.length > 0) {
      const configuredCode = process.env.ADMIN_INVITE_CODE || '';
      if (!configuredCode || !safeEqual(cleanAdminCode, configuredCode)) {
        return res.status(403).json({ error: 'Invalid admin invite code.' });
      }
      assignedRole = 'admin';
    }

    const existing = await store.findUserByEmail(cleanEmail);
    if (existing) {
      return res.status(409).json({ error: 'An account with this email already exists.' });
    }

    const hashedPassword = await bcrypt.hash(rawPassword, 10);

    const user = await store.createUser({
      name: cleanName,
      email: cleanEmail,
      password: hashedPassword,
      role: assignedRole,
    });

    const token = signToken(user);
    return res.status(201).json({
      token,
      user: store.sanitizeUser(user),
    });
  } catch (err) {
    if (err.code === 11000) {
      return res.status(409).json({ error: 'An account with this email already exists.' });
    }
    console.error('[Auth] Signup error:', err);
    return res.status(500).json({ error: 'Server error during signup.' });
  }
});

// POST /api/auth/login { email, password }
router.post('/login', applyAuthRateLimit, async (req, res) => {
  try {
    const { email, password } = req.body || {};
    const cleanEmail = String(email || '').trim().toLowerCase();
    const rawPassword = String(password || '');

    if (!cleanEmail || !rawPassword) {
      return res.status(400).json({ error: 'Email and password are required.' });
    }

    const user = await store.findUserByEmail(cleanEmail);
    if (!user) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    const isMatch = await bcrypt.compare(rawPassword, user.password);
    if (!isMatch) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    const token = signToken(user);
    return res.json({
      token,
      user: store.sanitizeUser(user),
    });
  } catch (err) {
    console.error('[Auth] Login error:', err);
    return res.status(500).json({ error: 'Server error during login.' });
  }
});

// POST /api/auth/logout — invalidates current JWT server-side
router.post('/logout', auth, async (req, res) => {
  try {
    await revokeToken(req.token);
    return res.json({ ok: true, message: 'Signed out and token revoked.' });
  } catch {
    return res.json({ ok: true });
  }
});

// GET /api/auth/me (protected)
router.get('/me', auth, async (req, res) => {
  try {
    const user = await store.findUserById(req.user.id);
    if (!user) {
      return res.status(404).json({ error: 'User not found.' });
    }
    return res.json({ user: store.sanitizeUser(user) });
  } catch (err) {
    console.error('[Auth] Me error:', err);
    return res.status(500).json({ error: 'Failed to load user profile.' });
  }
});

// GET /api/auth/profile — full profile with prediction history, points, global rank, accuracy
router.get('/profile', auth, async (req, res) => {
  try {
    const user = await store.findUserById(req.user.id);
    if (!user) {
      return res.status(404).json({ error: 'User not found.' });
    }
    const allPreds = await store.getAllPredictions();
    const globalLb = buildLeaderboard(allPreds);
    const myRankEntry = globalLb.find((r) => String(r.userId) === String(user.id)) || null;
    const myHistory = allPreds
      .filter((p) => String(p.userId) === String(user.id))
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
      .slice(0, 30);

    return res.json({
      user: store.sanitizeUser(user),
      stats: {
        rank: myRankEntry?.rank || null,
        totalFansRanked: globalLb.length,
        points: myRankEntry?.points || 0,
        exactHits: myRankEntry?.exactHits || 0,
        closeHits: myRankEntry?.closeHits || 0,
        totalPredictions: myRankEntry?.totalPredictions || 0,
        scoredPredictions: myRankEntry?.scoredPredictions || 0,
        accuracy: myRankEntry?.accuracy || 0,
      },
      history: myHistory,
    });
  } catch (err) {
    console.error('[Auth] Profile error:', err);
    return res.status(500).json({ error: 'Failed to load profile.' });
  }
});

// PATCH /api/auth/profile — update display name only (never role/email/password here)
router.patch('/profile', auth, async (req, res) => {
  try {
    const cleanName = String(req.body?.name || '').trim();
    if (cleanName.length < 2 || cleanName.length > 80) {
      return res.status(400).json({ error: 'Display name must be between 2 and 80 characters.' });
    }
    const updated = await store.updateUser(req.user.id, { name: cleanName });
    if (!updated) {
      return res.status(404).json({ error: 'User not found.' });
    }
    return res.json({ user: store.sanitizeUser(updated) });
  } catch (err) {
    console.error('[Auth] Profile update error:', err);
    return res.status(500).json({ error: 'Failed to update profile.' });
  }
});

export default router;
