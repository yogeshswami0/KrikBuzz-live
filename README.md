# Krikbuzz Live — Real-Time Cricket Match Centre with AI

**Live App**: https://krikbuzz-live-frontend-ao0m.onrender.com  
**Live API + WS**: https://krikbuzz-live-backend-85bw.onrender.com (`GET /api/health`, `wss://krikbuzz-live-backend-85bw.onrender.com/ws?matchId=demo&since=0`)  
**Deep-Dive Docs**: [ARCHITECTURE.md](./ARCHITECTURE.md)

A mobile-first, low-latency cricket match centre with **sub-second WebSocket fan-out**, **zero-gap reconnect replay**, **next-over predictions & live leaderboard**, **AI-moderated rate-limited fan chat**, **grounded "Ask the Match" Q&A**, **always-live demo ball simulator**, **Redis Pub/Sub multi-instance scaling**, and **PWA bonus features** (offline scorecard, wicket push notifications, and voice Q&A).

---

## Architecture

```mermaid
flowchart LR
  subgraph Client["Web Client (React + Vite + PWA)"]
    UI[Mobile-First Scoreboard & Tabs]
    WSClient[useMatchSocket + since=lastSeq]
    SW[Service Worker: Offline Cache + Push]
  end

  subgraph Edge["Load Balancer (Nginx)"]
    LB[Least-Conn + WS Upgrade]
  end

  subgraph API["Node.js + Express + Native ws (x2 Instances)"]
    B1[backend-1: API + WS Hub + Simulator]
    B2[backend-2: API + WS Hub]
  end

  subgraph Infra["Persistence & Fan-Out"]
    DB[(MongoDB / File Fallback)]
    Redis[(Redis Pub/Sub Channel)]
    LLM[Gemini / Groq / OpenRouter + Guardrails]
  end

  UI --> WSClient
  WSClient <-->|ws://host/ws?matchId=demo&since=N| LB
  UI -->|REST + Bearer JWT| LB
  LB --> B1
  LB --> B2
  B1 <--> Redis
  B2 <--> Redis
  B1 <--> DB
  B2 <--> DB
  B1 --> LLM
```

---

## Required API & WebSocket Contract

| Method & Endpoint | Auth | Description |
| --- | --- | --- |
| `GET /api/health` | Public | `{ "status": "ok", ... }` plus storage, pubsub, instanceId, demoLastSeq |
| `POST /api/auth/signup` | Public | `{ email, password, name }` → `201` `{ token, user }` (always assigns `role: "fan"`) |
| `POST /api/auth/login` | Public | `{ email, password }` → `200` `{ token, user }` |
| `GET /api/auth/me` | Bearer | Returns the authenticated user profile |
| `GET /api/matches` | Public | Lists matches including always-live `id: "demo"` with latest scorecard |
| `GET /api/matches/:id` | Public | Full match details, batting/bowling cards, fall of wickets, innings summaries |
| `GET /api/matches/:id/balls?since=<seq>` | Public | `{ balls: [...] }` every ball strictly after `seq`, sorted ascending |
| `WS /ws?matchId=<id>&since=<seq>` | Public | Replays missed balls (`seq > since`) in order before live stream; each ball has `"type": "ball"` and monotonic `"seq"` |
| `POST /api/matches/:id/predictions` | Bearer | `{ innings, over, bucket }` where `bucket ∈ { "0-5", "6-10", "11+" }`. Locked once over starts (`409`); one per fan per over (`409`) |
| `GET /api/matches/:id/predictions/me` | Bearer | Authenticated fan's predictions and scored points |
| `GET /api/matches/:id/leaderboard` | Public | Live ranked leaderboard (`10` exact, `3` adjacent, `0` otherwise) |
| `GET /api/matches/:id/chat?limit=50` | Public | Recent fan chat messages |
| `POST /api/matches/:id/chat` | Bearer | `{ text }` — rate limit **5 msgs / 10s** (`429`), AI moderation blocks abuse (`422`), WS fan-out |
| `POST /api/matches/:id/ask` | Optional | `{ question }` → `{ answer, grounded, refused, factsUsed, source }` |
| `POST /api/matches/:id/simulate` | **Admin only** | Drives next ball / forced outcome / pause / resume / reset (`403` for `fan`) |

---

## Feature Coverage

- **M1 Auth & Roles**: `bcryptjs` password hashing, signed Bearer JWT, server-enforced `fan` and `admin` roles (public signup cannot escalate to `admin`). Default seeded admin: `admin@krikbuzz.live` / `Admin@123`.
- **M2 Live Feed & Accurate Scorecard**: Monotonically increasing `seq` per match with unique `(matchId, seq)` index. Wides/no-balls do not increment legal balls; byes/leg-byes do. Accurate overs (`M.N`), CRR, RRR, target, strike rotation, free hits, batting & bowling cards, and fall of wickets.
- **M3 Realtime & Zero-Gap Replay**: Native `ws` server at `/ws`. Reconnecting clients pass `since=<lastSeq>`. While querying DB for missed balls, concurrent live events are buffered, deduplicated, and flushed in strict ascending `seq` order before switching to live delivery. Tested with **50 concurrent clients** receiving every ball well under 1s.
- **M4 Predictions & Leaderboard**: Unique DB index `(matchId, cycle, userId, innings, over)` prevents double predictions. Locked as soon as the first ball of that over is bowled. Automatically scored on over completion / innings end (`10` exact, `3` adjacent) with live WS leaderboard updates.
- **M5 Fan Chat**: Real-time chat per match, sliding-window rate limiter (**5 messages / 10 seconds** → HTTP `429` + `Retry-After`), and dual-layer AI moderation (fast deterministic safety guardrail + optional LLM check → HTTP `422`).
- **M6 Grounded AI**:
  - **(a) Ball-by-ball commentary**: One line generated strictly from the ball data, running **asynchronously** so it never blocks the live ball stream.
  - **(b) "Ask the match"**: Built on a canonical JSON fact sheet computed directly from stored balls, with out-of-scope refusal and a **post-generation numeric verifier** that rejects any number not present in the stored match facts.
- **M7 Product Quality**: Mobile-first dark stadium UI, `tabular-nums`, keyboard/tab semantics, `aria-live` score announcements, loading/empty/error states, and a **Test Replay** button to demonstrate reconnect catch-up live.
- **G1 Redis Pub/Sub Scaling**: `backend/services/pubsub.js` supports `REDIS_URL` with `ioredis` to fan out balls, commentary, chat, leaderboard updates, and innings summaries across 2+ backend instances (see `docker-compose.yml` + `nginx.conf`).
- **G2 AI Innings Summary**: 3 grounded bullet highlights generated automatically when an innings concludes.
- **Bonus Features (All 3 live)**:
  - **Wicket Push Notifications**: Browser Notification API + Service Worker `showNotification` toggle.
  - **PWA Offline Scorecard**: `manifest.webmanifest`, SVG icons, Service Worker caching, and `localStorage` snapshot fallback showing cached scorecard offline.
  - **Voice "Ask the Match"**: Web Speech API microphone input + optional TTS answer readout.

---

## Quick Start (Local Development)

### 1. Backend
```bash
cd backend
cp .env.example .env   # Optional: add MONGO_URI, REDIS_URL, GEMINI_API_KEY
npm install
npm start
```
- Runs on `http://localhost:5000` (WebSocket at `ws://localhost:5000/ws`)
- Uses **MongoDB** automatically when reachable (`MONGO_URI`), or falls back seamlessly to a persistent atomic file store (`backend/data/store.json`) so local testing works zero-config.
- Always-live `demo` match simulator starts automatically (1 ball every `2.5s`, looping forever with strictly increasing `seq`).

### 2. Frontend
```bash
cd frontend
npm install
npm run dev
```
- Runs on `http://localhost:3000` (proxies `/api` and `/ws` to backend port `5000`).

### 3. Run Unit & Contract Tests (Includes 50-Client Realtime Benchmark)
```bash
cd backend
npm test               # Unit tests (scorecard math, predictions, rate limit, AI guardrails)
npm run test:contract  # Full E2E contract + 50 concurrent WS clients + reconnect replay
```

### 4. Scale to 2 Instances with Redis Pub/Sub (Docker Compose)
```bash
docker compose up --build
```
- Spawns `mongo`, `redis`, `backend-1` (simulator on), `backend-2` (simulator off, receives balls via Redis), `nginx` LB on `:5000`, and `frontend` on `:3000`.

---

## Walkthrough FAQ

### 1. How does a reconnecting fan get missed balls?
Every delivery has a strictly monotonically increasing integer `seq` stored with a unique `(matchId, seq)` database index. The frontend tracks `lastSeq` and connects to `/ws?matchId=<id>&since=<lastSeq>`. On upgrade, the server sets `_replaying = true` for that socket, queries `seq > since` ordered ascending, and **buffers any live balls that arrive mid-query**. Once replay completes, buffered balls with `seq > lastSentSeq` are deduplicated, sorted ascending, and flushed before switching the socket to live fan-out. Result: **zero missed, zero duplicate, strictly ordered deliveries**.

### 2. How do you stop the AI from inventing stats?
Three-layer grounding defense:
1. **Canonical Fact Sheet**: Every stat (runs, wickets, overs, SR, economy, top scorer, fall of wickets, over summaries) is computed deterministically from stored balls and passed as the sole context JSON (`MATCH_FACTS`).
2. **Pre-LLM Refusal Guardrail**: Out-of-scope questions (weather, salaries, historical trivia, ball speed, betting/winner predictions) are intercepted and refused immediately without calling an LLM.
3. **Post-LLM Numeric Verifier**: Every numeric token in an LLM answer is checked against the set of allowed numbers derived from `MATCH_FACTS`. If the LLM invents even one unverified number, its answer is discarded and replaced with the deterministic database-backed answer or refusal.

### 3. What breaks first at 100,000 concurrent fans — and how do we fix it?
- **What breaks first**: (1) Single Node.js event loop / file descriptors & outbound bandwidth during fan-out (100k × ~1 KB JSON = ~100 MB per ball burst), and (2) DB read storms during reconnect replays after a brief network blip ("thundering herd" calling `getBallsSince`).
- **How to fix it**:
  1. **Edge WS Fan-Out Cluster**: Run 20–50 stateless WS gateway nodes behind L4/L7 LB (each handling 2k–5k sockets) subscribed to **Redis Pub/Sub / Redis Streams** (or NATS/Kafka).
  2. **Hot Ring Buffer in Redis**: Cache the last ~200 balls per match in a Redis Sorted Set/Stream (`ZRANGEBYSCORE` by `seq`) so 99.9% of reconnect replays hit RAM instead of MongoDB.
  3. **Jittered Reconnect Backoff + Delta Compression**: Clients reconnect with jittered exponential backoff; strip unchanged fields or send compact delta payloads.
  4. **Separate Write Path**: Keep the ball simulator / ingestion service isolated from public read/WS gateways so heavy read traffic never stalls scoring writes.

## Developer 
YOGESH SWAMI
