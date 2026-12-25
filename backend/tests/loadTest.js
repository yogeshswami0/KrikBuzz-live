/**
 * Krikbuzz Live WebSocket Scalability Load Tester
 * Usage:
 *   node backend/tests/loadTest.js --clients=50 --balls=5
 *   node backend/tests/loadTest.js --clients=500 --balls=5
 *
 * Measures REAL connection success, avg/P50/P95/P99 fan-out latency,
 * missing/duplicate events, CPU usage, RSS/heap memory, and throughput.
 */
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import WebSocket from 'ws';

const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const [k, v] = a.replace(/^--/, '').split('=');
    return [k, v === undefined ? 'true' : v];
  })
);

const CLIENTS = Math.max(1, Number(args.clients) || 50);
const BALLS = Math.max(1, Number(args.balls) || 5);

const tempDataFile = path.join(os.tmpdir(), `krikbuzz-load-${Date.now()}.json`);
process.env.DB_MODE = 'file';
process.env.DATA_FILE = tempDataFile;
process.env.SIMULATOR_ENABLED = 'false';
process.env.PORT = '0';

const { startServer } = await import('../server.js');
const { store } = await import('../services/store.js');
const { wsHub } = await import('../services/wsHub.js');
const { pubsub } = await import('../services/pubsub.js');
const { simulator } = await import('../services/simulator.js');

const percentile = (arr, p) => {
  if (arr.length === 0) return 0;
  const sorted = [...arr].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[idx];
};

const { server } = await startServer({ port: 0 });
const port = server.address().port;
const baseUrl = `http://127.0.0.1:${port}`;
const wsUrl = `ws://127.0.0.1:${port}/ws?matchId=demo&since=0`;

const sockets = [];

try {
  // Admin login
  const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: process.env.ADMIN_EMAIL || 'admin@krikbuzz.live',
      password: process.env.ADMIN_PASSWORD || 'Admin@123',
    }),
  });
  const { token: adminToken } = await loginRes.json();

  const receivedByClient = Array.from({ length: CLIENTS }, () => new Set());
  let duplicateEvents = 0;
  let totalBytesReceived = 0;
  const ballSentAt = new Map();
  const latencies = [];

  // Open clients in batches of 100 to avoid OS SYN queue spikes
  const connectStart = Date.now();
  for (let start = 0; start < CLIENTS; start += 100) {
    const end = Math.min(CLIENTS, start + 100);
    await Promise.all(
      Array.from({ length: end - start }, (_, offset) => {
        const idx = start + offset;
        return new Promise((resolve, reject) => {
          const ws = new WebSocket(wsUrl);
          sockets.push(ws);
          ws.on('message', (raw) => {
            totalBytesReceived += raw.length;
            let msg;
            try {
              msg = JSON.parse(raw.toString());
            } catch {
              return;
            }
            if (msg.type === 'ball') {
              const now = performance.now();
              if (receivedByClient[idx].has(msg.seq)) {
                duplicateEvents += 1;
              } else {
                receivedByClient[idx].add(msg.seq);
                const sent = ballSentAt.get(msg.seq);
                if (sent !== undefined) latencies.push(now - sent);
              }
            }
          });
          ws.once('open', resolve);
          ws.once('error', reject);
        });
      })
    );
  }
  const connectTimeMs = Date.now() - connectStart;

  // Brief settle for replay_complete
  await new Promise((r) => setTimeout(r, 150));

  const cpuStart = process.cpuUsage();
  const expectedSeqs = [];
  const benchStart = performance.now();

  for (let b = 0; b < BALLS; b++) {
    const expectedSeq = b + 1;
    const sentAt = performance.now();
    // Record timestamp BEFORE fetch so WS frames arriving before HTTP response finishes are timed accurately!
    ballSentAt.set(expectedSeq, sentAt);
    const res = await fetch(`${baseUrl}/api/matches/demo/simulate`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({ outcome: b % 2 === 0 ? '4' : '1' }),
    });
    const data = await res.json();
    const seq = data.ball.seq;
    if (seq !== expectedSeq) ballSentAt.set(seq, sentAt);
    expectedSeqs.push(seq);

    // Wait until all clients received this ball (or 3s timeout)
    const waitStart = Date.now();
    while (Date.now() - waitStart < 3000) {
      if (receivedByClient.every((set) => set.has(seq))) break;
      await new Promise((r) => setTimeout(r, 5));
    }
  }

  const totalBenchMs = performance.now() - benchStart;
  const cpuDiff = process.cpuUsage(cpuStart);
  const mem = process.memoryUsage();

  const expectedTotalDeliveries = CLIENTS * BALLS;
  let actualDeliveries = 0;
  for (const set of receivedByClient) {
    for (const seq of expectedSeqs) {
      if (set.has(seq)) actualDeliveries += 1;
    }
  }
  const missingEvents = expectedTotalDeliveries - actualDeliveries;
  const avgLat = latencies.length ? latencies.reduce((a, b) => a + b, 0) / latencies.length : 0;

  console.log(`\n=== Krikbuzz Live Load Test (${CLIENTS} clients × ${BALLS} balls) ===`);
  console.log(`  Connect time:       ${connectTimeMs} ms`);
  console.log(`  Events expected:    ${expectedTotalDeliveries}`);
  console.log(`  Events delivered:   ${actualDeliveries}`);
  console.log(`  Missing events:     ${missingEvents}`);
  console.log(`  Duplicate events:   ${duplicateEvents}`);
  console.log(`  Avg latency:        ${avgLat.toFixed(2)} ms`);
  console.log(`  P50 latency:        ${percentile(latencies, 50).toFixed(2)} ms`);
  console.log(`  P95 latency:        ${percentile(latencies, 95).toFixed(2)} ms`);
  console.log(`  P99 latency:        ${percentile(latencies, 99).toFixed(2)} ms`);
  console.log(`  CPU (user+sys):     ${((cpuDiff.user + cpuDiff.system) / 1000).toFixed(1)} ms`);
  console.log(`  Memory RSS / Heap:  ${(mem.rss / 1024 / 1024).toFixed(1)} MB / ${(mem.heapUsed / 1024 / 1024).toFixed(1)} MB`);
  console.log(`  Throughput:         ${((totalBytesReceived / 1024) / (totalBenchMs / 1000)).toFixed(1)} KB/s\n`);
} finally {
  for (const ws of sockets) ws.close();
  simulator.stop();
  wsHub.close();
  await pubsub.close();
  await store.close();
  await new Promise((r) => server.close(r));
  try {
    fs.unlinkSync(tempDataFile);
  } catch {
    // ignore
  }
}
