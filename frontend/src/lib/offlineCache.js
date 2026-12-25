const PREFIX = 'krikbuzz_cache_v1_';

export const saveMatchSnapshot = (matchId, { match, scorecard, balls, lastSeq }) => {
  try {
    const payload = {
      match,
      scorecard,
      balls: Array.isArray(balls) ? balls.slice(-120) : [],
      lastSeq: Number(lastSeq || 0),
      savedAt: new Date().toISOString(),
    };
    localStorage.setItem(`${PREFIX}${matchId}`, JSON.stringify(payload));
  } catch {
    // Quota exceeded or private mode; ignore silently
  }
};

export const loadMatchSnapshot = (matchId) => {
  try {
    const raw = localStorage.getItem(`${PREFIX}${matchId}`);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
};
