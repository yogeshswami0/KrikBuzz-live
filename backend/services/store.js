import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import User from '../models/User.js';
import Match from '../models/Match.js';
import Ball from '../models/Ball.js';
import Prediction from '../models/Prediction.js';
import ChatMessage from '../models/ChatMessage.js';
import { DEFAULT_MATCHES } from './cricketEngine.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const clone = (v) => JSON.parse(JSON.stringify(v));

class DataStore {
  constructor() {
    this.mode = 'file'; // 'mongo' | 'file'
    this.dataFile = path.resolve(
      process.env.DATA_FILE || path.join(__dirname, '..', 'data', 'store.json')
    );
    this.state = {
      users: [],
      matches: [],
      balls: [],
      predictions: [],
      chatMessages: [],
      pushSubscriptions: [],
    };
    this._saveTimer = null;
    this._saving = false;
    this._nextFileId = 1;
  }

  async init() {
    const dbMode = (process.env.DB_MODE || 'auto').toLowerCase();
    const mongoUri = process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/krikbuzz-live';

    if (dbMode !== 'file') {
      try {
        await mongoose.connect(mongoUri, {
          serverSelectionTimeoutMS: dbMode === 'mongo' ? 8000 : 1800,
          connectTimeoutMS: dbMode === 'mongo' ? 8000 : 1800,
        });
        this.mode = 'mongo';
        console.log(`[Store] Connected to MongoDB (${mongoUri.replace(/\/\/([^:]+):([^@]+)@/, '//***:***@')})`);
      } catch (err) {
        if (dbMode === 'mongo') {
          throw err;
        }
        console.warn(`[Store] MongoDB unreachable (${err.message}). Using persistent file store: ${this.dataFile}`);
        this.mode = 'file';
        this._loadFile();
      }
    } else {
      this.mode = 'file';
      this._loadFile();
      console.log(`[Store] Using persistent file store: ${this.dataFile}`);
    }

    await this._seedDefaults();
    return this.mode;
  }

  _loadFile() {
    const dir = path.dirname(this.dataFile);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    if (fs.existsSync(this.dataFile)) {
      try {
        const raw = fs.readFileSync(this.dataFile, 'utf-8');
        const parsed = JSON.parse(raw);
        this.state = {
          users: Array.isArray(parsed.users) ? parsed.users : [],
          matches: Array.isArray(parsed.matches) ? parsed.matches : [],
          balls: Array.isArray(parsed.balls) ? parsed.balls : [],
          predictions: Array.isArray(parsed.predictions) ? parsed.predictions : [],
          chatMessages: Array.isArray(parsed.chatMessages) ? parsed.chatMessages : [],
          pushSubscriptions: Array.isArray(parsed.pushSubscriptions) ? parsed.pushSubscriptions : [],
        };
        this._nextFileId = Number(parsed._nextFileId || Date.now());
      } catch (err) {
        console.warn('[Store] Failed to read existing store file, starting fresh:', err.message);
      }
    }
  }

  _scheduleSave() {
    if (this.mode !== 'file') return;
    if (this._saveTimer) return;
    this._saveTimer = setTimeout(() => {
      this._saveTimer = null;
      this.flushFile();
    }, 80);
  }

  flushFile() {
    if (this.mode !== 'file' || this._saving) return;
    this._saving = true;
    try {
      const dir = path.dirname(this.dataFile);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      const tmp = `${this.dataFile}.tmp`;
      const payload = JSON.stringify({ ...this.state, _nextFileId: this._nextFileId });
      fs.writeFileSync(tmp, payload, 'utf-8');
      fs.renameSync(tmp, this.dataFile);
    } catch (err) {
      console.error('[Store] Failed to persist file store:', err.message);
    } finally {
      this._saving = false;
    }
  }

  _genId(prefix = 'id') {
    this._nextFileId += 1;
    return `${prefix}_${Date.now().toString(36)}_${this._nextFileId.toString(36)}`;
  }

  async _seedDefaults() {
    // Seed default matches (always ensures match id "demo" exists)
    for (const def of DEFAULT_MATCHES) {
      const existing = await this.getMatchById(def.id);
      if (!existing) {
        if (this.mode === 'mongo') {
          await Match.create(def);
        } else {
          this.state.matches.push({
            ...clone(def),
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          });
          this._scheduleSave();
        }
      }
    }

    // Seed default admin account if missing
    const adminEmail = (process.env.ADMIN_EMAIL || 'admin@krikbuzz.live').toLowerCase();
    const existingAdmin = await this.findUserByEmail(adminEmail);
    if (!existingAdmin) {
      const adminPassword = process.env.ADMIN_PASSWORD || 'Admin@123';
      const hashed = await bcrypt.hash(adminPassword, 10);
      await this.createUser({
        name: process.env.ADMIN_NAME || 'Match Admin',
        email: adminEmail,
        password: hashed,
        role: 'admin',
      });
      console.log(`[Store] Seeded admin account: ${adminEmail}`);
    }
  }

  // ---------- USERS ----------
  async findUserByEmail(email) {
    const clean = String(email || '').trim().toLowerCase();
    if (this.mode === 'mongo') {
      const doc = await User.findOne({ email: clean }).lean();
      if (!doc) return null;
      return { ...doc, id: String(doc._id) };
    }
    const found = this.state.users.find((u) => u.email === clean);
    return found ? clone(found) : null;
  }

  async findUserById(id) {
    const clean = String(id || '');
    if (this.mode === 'mongo') {
      if (!mongoose.isValidObjectId(clean)) return null;
      const doc = await User.findById(clean).lean();
      if (!doc) return null;
      return { ...doc, id: String(doc._id) };
    }
    const found = this.state.users.find((u) => String(u.id) === clean);
    return found ? clone(found) : null;
  }

  async createUser({ name, email, password, role = 'fan' }) {
    const cleanEmail = String(email).trim().toLowerCase();
    const cleanName = String(name).trim();
    const safeRole = role === 'admin' ? 'admin' : 'fan';

    if (this.mode === 'mongo') {
      const doc = await User.create({ name: cleanName, email: cleanEmail, password, role: safeRole });
      const obj = doc.toObject();
      return { id: String(obj._id), name: obj.name, email: obj.email, role: obj.role, createdAt: obj.createdAt };
    }

    if (this.state.users.some((u) => u.email === cleanEmail)) {
      const err = new Error('Duplicate email');
      err.code = 11000;
      throw err;
    }

    const user = {
      id: this._genId('usr'),
      name: cleanName,
      email: cleanEmail,
      password,
      role: safeRole,
      createdAt: new Date().toISOString(),
    };
    this.state.users.push(user);
    this._scheduleSave();
    return clone(user);
  }

  sanitizeUser(user) {
    if (!user) return null;
    return {
      id: String(user.id || user._id),
      name: user.name,
      email: user.email,
      role: user.role,
      createdAt: user.createdAt,
    };
  }

  async updateUser(id, updates) {
    const cleanUpdates = {};
    if (updates.name !== undefined) cleanUpdates.name = String(updates.name).trim();
    if (this.mode === 'mongo') {
      if (!mongoose.isValidObjectId(id)) return null;
      const doc = await User.findByIdAndUpdate(id, { $set: cleanUpdates }, { new: true }).lean();
      return doc ? { ...doc, id: String(doc._id) } : null;
    }
    const user = this.state.users.find((u) => String(u.id) === String(id));
    if (!user) return null;
    Object.assign(user, cleanUpdates);
    this._scheduleSave();
    return clone(user);
  }

  // ---------- MATCHES ----------
  async getMatches() {
    if (this.mode === 'mongo') {
      return Match.find({}).sort({ id: 1 }).lean();
    }
    return clone(this.state.matches).sort((a, b) => (a.id === 'demo' ? -1 : b.id === 'demo' ? 1 : a.id.localeCompare(b.id)));
  }

  async getMatchById(id) {
    if (this.mode === 'mongo') {
      return Match.findOne({ id }).lean();
    }
    const found = this.state.matches.find((m) => m.id === id);
    return found ? clone(found) : null;
  }

  async updateMatch(id, updates) {
    if (this.mode === 'mongo') {
      return Match.findOneAndUpdate({ id }, { $set: updates }, { new: true }).lean();
    }
    const idx = this.state.matches.findIndex((m) => m.id === id);
    if (idx === -1) return null;
    this.state.matches[idx] = {
      ...this.state.matches[idx],
      ...clone(updates),
      updatedAt: new Date().toISOString(),
    };
    this._scheduleSave();
    return clone(this.state.matches[idx]);
  }

  async appendInningsSummary(matchId, summary) {
    if (this.mode === 'mongo') {
      return Match.findOneAndUpdate(
        { id: matchId },
        { $push: { inningsSummaries: { $each: [summary], $slice: -10 } } },
        { new: true }
      ).lean();
    }
    const idx = this.state.matches.findIndex((m) => m.id === matchId);
    if (idx === -1) return null;
    const list = this.state.matches[idx].inningsSummaries || [];
    list.push(clone(summary));
    this.state.matches[idx].inningsSummaries = list.slice(-10);
    this._scheduleSave();
    return clone(this.state.matches[idx]);
  }

  // ---------- BALLS ----------
  async getBallsSince(matchId, sinceSeq = 0, limit = null) {
    const since = Number.isFinite(Number(sinceSeq)) ? Math.max(0, Math.floor(Number(sinceSeq))) : 0;
    if (this.mode === 'mongo') {
      let query = Ball.find({ matchId, seq: { $gt: since } }).sort({ seq: 1 });
      if (limit && limit > 0) query = query.limit(limit);
      const docs = await query.lean();
      return docs.map(({ _id, __v, ...rest }) => rest);
    }
    const filtered = this.state.balls
      .filter((b) => b.matchId === matchId && Number(b.seq) > since)
      .sort((a, b) => a.seq - b.seq);
    const sliced = limit && limit > 0 ? filtered.slice(0, limit) : filtered;
    return clone(sliced);
  }

  async getBallsForCycle(matchId, cycle) {
    const c = Number(cycle || 1);
    if (this.mode === 'mongo') {
      const docs = await Ball.find({ matchId, cycle: c }).sort({ seq: 1 }).lean();
      return docs.map(({ _id, __v, ...rest }) => rest);
    }
    return clone(
      this.state.balls
        .filter((b) => b.matchId === matchId && Number(b.cycle || 1) === c)
        .sort((a, b) => a.seq - b.seq)
    );
  }

  async getAllBalls(matchId) {
    return this.getBallsSince(matchId, 0);
  }

  async addBall(ballData) {
    if (this.mode === 'mongo') {
      const doc = await Ball.create(ballData);
      const { _id, __v, ...rest } = doc.toObject();
      await Match.updateOne(
        { id: ballData.matchId },
        {
          $max: { lastSeq: ballData.seq },
          $set: { cycle: ballData.cycle, currentInnings: ballData.innings, status: 'live' },
        }
      );
      return rest;
    }

    if (this.state.balls.some((b) => b.matchId === ballData.matchId && b.seq === ballData.seq)) {
      const err = new Error('Duplicate ball seq');
      err.code = 11000;
      throw err;
    }
    this.state.balls.push(clone(ballData));

    const match = this.state.matches.find((m) => m.id === ballData.matchId);
    if (match) {
      match.lastSeq = Math.max(match.lastSeq || 0, ballData.seq);
      match.cycle = ballData.cycle;
      match.currentInnings = ballData.innings;
      if (match.status !== 'completed' || match.loopForever) {
        match.status = 'live';
      }
      match.updatedAt = new Date().toISOString();
    }
    this._scheduleSave();
    return clone(ballData);
  }

  async updateBallCommentary(matchId, seq, commentary, source = 'deterministic') {
    if (this.mode === 'mongo') {
      await Ball.updateOne(
        { matchId, seq },
        { $set: { commentary, commentarySource: source } }
      );
      return;
    }
    const ball = this.state.balls.find((b) => b.matchId === matchId && b.seq === seq);
    if (ball) {
      ball.commentary = commentary;
      ball.commentarySource = source;
      this._scheduleSave();
    }
  }

  // ---------- PREDICTIONS ----------
  async createPrediction({ matchId, cycle = 1, userId, userName, innings, over, bucket }) {
    const cleanCycle = Number(cycle);
    const cleanInn = Number(innings);
    const cleanOver = Number(over);

    if (this.mode === 'mongo') {
      const doc = await Prediction.create({
        matchId,
        cycle: cleanCycle,
        userId: String(userId),
        userName,
        innings: cleanInn,
        over: cleanOver,
        bucket,
      });
      const obj = doc.toObject();
      return { ...obj, id: String(obj._id) };
    }

    const exists = this.state.predictions.some(
      (p) =>
        p.matchId === matchId &&
        Number(p.cycle || 1) === cleanCycle &&
        String(p.userId) === String(userId) &&
        Number(p.innings) === cleanInn &&
        Number(p.over) === cleanOver
    );
    if (exists) {
      const err = new Error('Duplicate prediction for this over');
      err.code = 11000;
      throw err;
    }

    const pred = {
      id: this._genId('pred'),
      matchId,
      cycle: cleanCycle,
      userId: String(userId),
      userName,
      innings: cleanInn,
      over: cleanOver,
      bucket,
      scored: false,
      actualRuns: null,
      actualBucket: null,
      points: 0,
      scoredAt: null,
      createdAt: new Date().toISOString(),
    };
    this.state.predictions.push(pred);
    this._scheduleSave();
    return clone(pred);
  }

  async getPredictions(matchId, filter = {}) {
    if (this.mode === 'mongo') {
      const query = { matchId, ...filter };
      const docs = await Prediction.find(query).sort({ createdAt: -1 }).lean();
      return docs.map((d) => ({ ...d, id: String(d._id) }));
    }
    return clone(
      this.state.predictions
        .filter((p) => {
          if (p.matchId !== matchId) return false;
          for (const [k, v] of Object.entries(filter)) {
            if (v !== undefined && String(p[k]) !== String(v)) return false;
          }
          return true;
        })
        .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
    );
  }

  async scorePredictionRecord(id, { actualRuns, actualBucket, points }) {
    const scoredAt = new Date().toISOString();
    if (this.mode === 'mongo') {
      return Prediction.findByIdAndUpdate(
        id,
        { $set: { scored: true, actualRuns, actualBucket, points, scoredAt } },
        { new: true }
      ).lean();
    }
    const pred = this.state.predictions.find((p) => String(p.id) === String(id));
    if (pred) {
      pred.scored = true;
      pred.actualRuns = actualRuns;
      pred.actualBucket = actualBucket;
      pred.points = points;
      pred.scoredAt = scoredAt;
      this._scheduleSave();
      return clone(pred);
    }
    return null;
  }

  // ---------- CHAT ----------
  async addChatMessage({ matchId, userId, userName, role = 'fan', text }) {
    if (this.mode === 'mongo') {
      const doc = await ChatMessage.create({ matchId, userId: String(userId), userName, role, text });
      const obj = doc.toObject();
      return {
        id: String(obj._id),
        matchId: obj.matchId,
        userId: obj.userId,
        userName: obj.userName,
        role: obj.role,
        text: obj.text,
        createdAt: obj.createdAt instanceof Date ? obj.createdAt.toISOString() : obj.createdAt,
      };
    }

    const msg = {
      id: this._genId('msg'),
      matchId,
      userId: String(userId),
      userName,
      role,
      text,
      createdAt: new Date().toISOString(),
    };
    this.state.chatMessages.push(msg);
    // Keep last 500 chat messages per match in file store
    if (this.state.chatMessages.length > 2000) {
      this.state.chatMessages = this.state.chatMessages.slice(-2000);
    }
    this._scheduleSave();
    return clone(msg);
  }

  async getChatMessages(matchId, limit = 50) {
    const safeLimit = Math.min(200, Math.max(1, Number(limit) || 50));
    if (this.mode === 'mongo') {
      const docs = await ChatMessage.find({ matchId })
        .sort({ createdAt: -1 })
        .limit(safeLimit)
        .lean();
      return docs
        .reverse()
        .map((d) => ({
          id: String(d._id),
          matchId: d.matchId,
          userId: d.userId,
          userName: d.userName,
          role: d.role,
          text: d.text,
          createdAt: d.createdAt instanceof Date ? d.createdAt.toISOString() : d.createdAt,
        }));
    }
    return clone(
      this.state.chatMessages
        .filter((m) => m.matchId === matchId)
        .slice(-safeLimit)
    );
  }

  // ---------- PUSH SUBSCRIPTIONS (BONUS) ----------
  async savePushSubscription(sub) {
    if (this.mode === 'file') {
      const exists = this.state.pushSubscriptions.some((s) => s.endpoint === sub.endpoint);
      if (!exists) {
        this.state.pushSubscriptions.push({ ...sub, createdAt: new Date().toISOString() });
        this._scheduleSave();
      }
    }
    return true;
  }

  async allocateNextSeq(matchId) {
    if (this.mode === 'mongo') {
      const updated = await Match.findOneAndUpdate(
        { id: matchId },
        { $inc: { lastSeq: 1 } },
        { new: true }
      ).lean();
      return updated ? updated.lastSeq : null;
    }
    const match = this.state.matches.find((m) => m.id === matchId);
    if (!match) return null;
    match.lastSeq = Number(match.lastSeq || 0) + 1;
    this._scheduleSave();
    return match.lastSeq;
  }

  async scorePredictionRecordAtomic(id, { actualRuns, actualBucket, points }) {
    const scoredAt = new Date().toISOString();
    if (this.mode === 'mongo') {
      return Prediction.findOneAndUpdate(
        { _id: id, scored: false },
        { $set: { scored: true, actualRuns, actualBucket, points, scoredAt } },
        { new: true }
      ).lean();
    }
    const pred = this.state.predictions.find((p) => String(p.id) === String(id) && !p.scored);
    if (!pred) return null;
    pred.scored = true;
    pred.actualRuns = actualRuns;
    pred.actualBucket = actualBucket;
    pred.points = points;
    pred.scoredAt = scoredAt;
    this._scheduleSave();
    return clone(pred);
  }

  async getAllPredictions() {
    if (this.mode === 'mongo') {
      const docs = await Prediction.find({}).sort({ createdAt: -1 }).lean();
      return docs.map((d) => ({ ...d, id: String(d._id) }));
    }
    return clone(this.state.predictions);
  }

  async getPredictionStats() {
    if (this.mode === 'mongo') {
      const [total, scored] = await Promise.all([
        Prediction.countDocuments({}),
        Prediction.countDocuments({ scored: true }),
      ]);
      return { total, scored, pending: Math.max(0, total - scored) };
    }
    const total = this.state.predictions.length;
    const scored = this.state.predictions.filter((p) => p.scored).length;
    return { total, scored, pending: Math.max(0, total - scored) };
  }

  async deleteChatMessage(matchId, msgId) {
    if (this.mode === 'mongo') {
      if (!mongoose.isValidObjectId(msgId)) return false;
      const res = await ChatMessage.deleteOne({ _id: msgId, matchId });
      return res.deletedCount > 0;
    }
    const idx = this.state.chatMessages.findIndex(
      (m) => m.matchId === matchId && String(m.id) === String(msgId)
    );
    if (idx === -1) return false;
    this.state.chatMessages.splice(idx, 1);
    this._scheduleSave();
    return true;
  }

  async getPushSubscriptions() {
    return clone(this.state.pushSubscriptions || []);
  }

  async removePushSubscription(endpoint) {
    if (this.mode === 'file') {
      this.state.pushSubscriptions = this.state.pushSubscriptions.filter((s) => s.endpoint !== endpoint);
      this._scheduleSave();
    }
    return true;
  }

  async getStatsSummary() {
    if (this.mode === 'mongo') {
      const [users, matches, balls, chatMessages] = await Promise.all([
        User.countDocuments({}),
        Match.countDocuments({}),
        Ball.countDocuments({}),
        ChatMessage.countDocuments({}),
      ]);
      return { users, matches, balls, chatMessages };
    }
    return {
      users: this.state.users.length,
      matches: this.state.matches.length,
      balls: this.state.balls.length,
      chatMessages: this.state.chatMessages.length,
    };
  }

  getStatus() {
    return { mode: this.mode };
  }

  async close() {
    if (this.mode === 'file') {
      if (this._saveTimer) {
        clearTimeout(this._saveTimer);
        this._saveTimer = null;
      }
      this.flushFile();
    } else {
      await mongoose.disconnect();
    }
  }
}

export const store = new DataStore();
