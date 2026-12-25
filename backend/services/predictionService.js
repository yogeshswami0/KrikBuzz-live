/**
 * Prediction bucketing, locking, scoring, and leaderboard logic.
 * Requirement M4:
 *  - Buckets: '0-5', '6-10', '11+'
 *  - Locked when the over starts
 *  - One prediction per fan per over
 *  - Scored after the over: 10 exact, 3 adjacent, 0 otherwise
 */

export const BUCKETS = ['0-5', '6-10', '11+'];

export const isValidBucket = (bucket) => BUCKETS.includes(bucket);

export const getRunsBucket = (runs) => {
  const n = Number(runs || 0);
  if (n <= 5) return '0-5';
  if (n <= 10) return '6-10';
  return '11+';
};

export const scorePrediction = (predictedBucket, actualRuns) => {
  const actualBucket = getRunsBucket(actualRuns);
  const pIdx = BUCKETS.indexOf(predictedBucket);
  const aIdx = BUCKETS.indexOf(actualBucket);

  if (pIdx === -1 || aIdx === -1) {
    return { actualBucket, points: 0, outcome: 'miss' };
  }

  const diff = Math.abs(pIdx - aIdx);
  if (diff === 0) return { actualBucket, points: 10, outcome: 'exact' };
  if (diff === 1) return { actualBucket, points: 3, outcome: 'close' };
  return { actualBucket, points: 0, outcome: 'miss' };
};

/**
 * Check if predicting for (innings, over) is locked.
 * Locked as soon as ANY ball in that over has been bowled, or the match has passed that innings/over.
 */
export const isPredictionLocked = (scorecard, balls, innings, over) => {
  const cycle = scorecard.cycle || 1;
  const inn = Number(innings);
  const ov = Number(over);

  if (inn < scorecard.currentInnings) return true;

  // Check if any ball in the requested (cycle, innings, over) has already been recorded
  const started = balls.some(
    (b) => (b.cycle || 1) === cycle && Number(b.innings) === inn && Number(b.over) === ov
  );
  if (started) return true;

  // If current innings is complete and caller tries to predict another over in that innings
  const innDetail = scorecard.inningsData.find((i) => i.innings === inn);
  if (innDetail && innDetail.isComplete) return true;

  return false;
};

export const buildLeaderboard = (predictions = []) => {
  const byUser = new Map();

  for (const p of predictions) {
    const uid = String(p.userId);
    if (!byUser.has(uid)) {
      byUser.set(uid, {
        userId: uid,
        name: p.userName || 'Fan',
        points: 0,
        exactHits: 0,
        closeHits: 0,
        misses: 0,
        totalPredictions: 0,
        scoredPredictions: 0,
      });
    }
    const row = byUser.get(uid);
    row.totalPredictions += 1;
    if (p.userName) row.name = p.userName;
    if (p.scored) {
      row.scoredPredictions += 1;
      const pts = Number(p.points || 0);
      row.points += pts;
      if (pts === 10) row.exactHits += 1;
      else if (pts === 3) row.closeHits += 1;
      else row.misses += 1;
    }
  }

  return Array.from(byUser.values())
    .sort((a, b) => {
      if (b.points !== a.points) return b.points - a.points;
      if (b.exactHits !== a.exactHits) return b.exactHits - a.exactHits;
      if (b.closeHits !== a.closeHits) return b.closeHits - a.closeHits;
      if (a.scoredPredictions !== b.scoredPredictions) return a.scoredPredictions - b.scoredPredictions;
      return a.name.localeCompare(b.name);
    })
    .map((entry, idx) => ({
      rank: idx + 1,
      ...entry,
      accuracy:
        entry.scoredPredictions > 0
          ? Number(((entry.exactHits / entry.scoredPredictions) * 100).toFixed(0))
          : 0,
    }));
};
