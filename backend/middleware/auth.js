import jwt from 'jsonwebtoken';

export const getJwtSecret = () => process.env.JWT_SECRET || 'krikbuzz_live_dev_secret_change_in_prod';

// Server-side revoked token blocklist (TTL-cleaned).
// In multi-instance deployments with Redis, also checks Redis via hook if registered.
const revokedTokens = new Map(); // token -> expiresAtMs
let redisCheckFn = null;
let redisRevokeFn = null;

export const configureTokenRevocationStore = ({ check, revoke }) => {
  redisCheckFn = check;
  redisRevokeFn = revoke;
};

const cleanupRevoked = () => {
  const now = Date.now();
  for (const [tok, exp] of revokedTokens.entries()) {
    if (exp <= now) revokedTokens.delete(tok);
  }
};

export const revokeToken = async (token) => {
  if (!token) return;
  cleanupRevoked();
  let expMs = Date.now() + 7 * 24 * 60 * 60 * 1000;
  try {
    const decoded = jwt.decode(token);
    if (decoded?.exp) expMs = decoded.exp * 1000;
  } catch {
    // ignore
  }
  const ttlSec = Math.max(60, Math.ceil((expMs - Date.now()) / 1000));
  revokedTokens.set(token, expMs);
  if (redisRevokeFn) {
    try {
      await redisRevokeFn(token, ttlSec);
    } catch {
      // ignore transient redis failure
    }
  }
};

export const isTokenRevoked = async (token) => {
  if (!token) return false;
  cleanupRevoked();
  if (revokedTokens.has(token)) return true;
  if (redisCheckFn) {
    try {
      return await redisCheckFn(token);
    } catch {
      return false;
    }
  }
  return false;
};

export const signToken = (user) =>
  jwt.sign(
    {
      id: String(user.id || user._id),
      email: user.email,
      name: user.name,
      role: user.role === 'admin' ? 'admin' : 'fan',
    },
    getJwtSecret(),
    { expiresIn: '7d' }
  );

export const extractBearerToken = (req) => {
  const header = req.header('Authorization') || '';
  if (!header.startsWith('Bearer ')) return null;
  const token = header.slice(7).trim();
  return token || null;
};

export const auth = async (req, res, next) => {
  const token = extractBearerToken(req);
  if (!token) {
    return res.status(401).json({ error: 'Authentication required. Provide Authorization: Bearer <token>.' });
  }
  if (await isTokenRevoked(token)) {
    return res.status(401).json({ error: 'Token has been revoked. Please log in again.' });
  }
  try {
    const decoded = jwt.verify(token, getJwtSecret());
    req.token = token;
    req.user = {
      id: String(decoded.id),
      email: decoded.email,
      name: decoded.name,
      role: decoded.role === 'admin' ? 'admin' : 'fan',
    };
    return next();
  } catch {
    return res.status(401).json({ error: 'Invalid or expired authentication token.' });
  }
};

export const optionalAuth = async (req, _res, next) => {
  const token = extractBearerToken(req);
  if (token && !(await isTokenRevoked(token))) {
    try {
      const decoded = jwt.verify(token, getJwtSecret());
      req.token = token;
      req.user = {
        id: String(decoded.id),
        email: decoded.email,
        name: decoded.name,
        role: decoded.role === 'admin' ? 'admin' : 'fan',
      };
    } catch {
      req.user = null;
    }
  }
  return next();
};

export const requireAdmin = (req, res, next) => {
  if (!req.user) {
    return res.status(401).json({ error: 'Authentication required.' });
  }
  if (req.user.role !== 'admin') {
    return res.status(403).json({ error: 'Forbidden: admin role required.' });
  }
  return next();
};
