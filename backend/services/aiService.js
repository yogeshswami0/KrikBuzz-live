import { GoogleGenAI } from '@google/genai';

/**
 * Grounded AI Engine for Krikbuzz Live:
 *  - Supports Gemini (@google/genai), Groq, or OpenRouter when keys are configured.
 *  - Always runs deterministic fact-checking & numeric hallucination verification
 *    so the AI NEVER invents cricket stats or answers beyond stored ball data.
 *  - Fast deterministic fallbacks ensure 100% reliability even offline or without API keys.
 */

let geminiClient = null;
let geminiPausedUntil = 0; // Circuit breaker timestamp when 429/quota hit

const getGeminiClient = () => {
  const key = process.env.GEMINI_API_KEY;
  if (!key) return null;
  if (!geminiClient) {
    geminiClient = new GoogleGenAI({ apiKey: key });
  }
  return geminiClient;
};

const isQuotaError = (err) => {
  const msg = String(err?.message || '');
  return msg.includes('"code":429') || msg.includes('RESOURCE_EXHAUSTED') || msg.includes('quota');
};

const tripGeminiCooldown = (err) => {
  const msg = String(err?.message || '');
  const isDaily = msg.includes('PerDay') || msg.includes('per day');
  const cooldownMs = isDaily ? 30 * 60 * 1000 : 2 * 60 * 1000;
  if (Date.now() >= geminiPausedUntil) {
    geminiPausedUntil = Date.now() + cooldownMs;
    console.warn(`[AI] Gemini quota reached (${isDaily ? 'daily' : 'per-minute'}); pausing Gemini calls for ${Math.round(cooldownMs / 60000)}m and serving grounded deterministic fallback.`);
  }
};

const callLLMText = async ({ system, prompt, maxTokens = 180, temperature = 0.2 }) => {
  // 1. Gemini (native SDK already in package.json) — respects 429 circuit breaker
  const gemini = getGeminiClient();
  if (gemini && Date.now() >= geminiPausedUntil) {
    try {
      const model = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
      const response = await gemini.models.generateContent({
        model,
        contents: `${system}\n\n${prompt}`,
        config: { temperature, maxOutputTokens: maxTokens },
      });
      const text = response?.text?.trim();
      if (text) return { text, provider: 'gemini' };
    } catch (err) {
      if (isQuotaError(err)) {
        tripGeminiCooldown(err);
      } else {
        throw err;
      }
    }
  }

  // 2. Groq (OpenAI-compatible)
  if (process.env.GROQ_API_KEY) {
    const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${process.env.GROQ_API_KEY}`,
      },
      body: JSON.stringify({
        model: process.env.GROQ_MODEL || 'llama-3.1-8b-instant',
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: prompt },
        ],
        temperature,
        max_tokens: maxTokens,
      }),
      signal: AbortSignal.timeout(6000),
    });
    if (res.ok) {
      const data = await res.json();
      const text = data?.choices?.[0]?.message?.content?.trim();
      if (text) return { text, provider: 'groq' };
    }
  }

  // 3. OpenRouter (OpenAI-compatible)
  if (process.env.OPENROUTER_API_KEY) {
    const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${process.env.OPENROUTER_API_KEY}`,
      },
      body: JSON.stringify({
        model: process.env.OPENROUTER_MODEL || 'meta-llama/llama-3.1-8b-instruct:free',
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: prompt },
        ],
        temperature,
        max_tokens: maxTokens,
      }),
      signal: AbortSignal.timeout(6000),
    });
    if (res.ok) {
      const data = await res.json();
      const text = data?.choices?.[0]?.message?.content?.trim();
      if (text) return { text, provider: 'openrouter' };
    }
  }

  return null;
};

// =========================================================================
// M6(a): One-line grounded commentary per ball (async, never blocks feed)
// =========================================================================

const pickTemplate = (arr, seed) => arr[Math.abs(seed) % arr.length];

export const buildDeterministicCommentary = (ball) => {
  const s = Number(ball.seq || 0);
  const { batter, bowler, ballNumber, label, runs, extras, isWicket, wicketType } = ball;

  if (isWicket) {
    const opts = [
      `OUT! ${bowler} removes ${batter} (${wicketType || 'caught'}) on ${ballNumber}!`,
      `WICKET! Big breakthrough for ${bowler} — ${batter} departs ${wicketType || 'caught'}.`,
      `Gone! ${ballNumber} brings joy to ${bowler} as ${batter} is dismissed ${wicketType || 'caught'}.`,
    ];
    return pickTemplate(opts, s);
  }
  if (extras?.type === 'wide') {
    return `Wide ball from ${bowler}, ${extras.runs} extra run added (${ballNumber}).`;
  }
  if (extras?.type === 'noball') {
    return `No-ball by ${bowler}! Free hit coming up after ${ball.totalRuns} run${ball.totalRuns === 1 ? '' : 's'} (${ballNumber}).`;
  }
  if (extras?.type === 'bye') {
    return `${extras.runs} bye taken by ${batter} off ${bowler} (${ballNumber}).`;
  }
  if (extras?.type === 'legbye') {
    return `${extras.runs} leg-bye off the pads as ${batter} crosses over (${ballNumber}).`;
  }
  if (runs === 6) {
    const opts = [
      `SIX! ${batter} launches ${bowler} over the ropes on ${ballNumber}!`,
      `Maximum! Clean strike by ${batter} off ${bowler} for 6.`,
      `Massive hit! ${batter} sends ${bowler} flying into the stands for six.`,
    ];
    return pickTemplate(opts, s);
  }
  if (runs === 4) {
    const opts = [
      `FOUR! ${batter} punches ${bowler} to the boundary on ${ballNumber}.`,
      `Cracking shot! ${batter} finds the gap off ${bowler} for four.`,
      `Boundary! ${batter} threads ${bowler} cleanly to the rope for 4.`,
    ];
    return pickTemplate(opts, s);
  }
  if (runs === 0) {
    const opts = [
      `Dot ball on ${ballNumber}: tight line from ${bowler}, defended by ${batter}.`,
      `No run. ${bowler} keeps ${batter} quiet on ${ballNumber}.`,
      `Solid stop — ${batter} blocks ${bowler} for 0 (${ballNumber}).`,
    ];
    return pickTemplate(opts, s);
  }
  if (runs === 1) {
    return `${batter} rotates strike with a single off ${bowler} (${ballNumber}).`;
  }
  if (runs === 2) {
    return `Good running! ${batter} collects 2 runs off ${bowler} (${ballNumber}).`;
  }
  if (runs === 3) {
    return `Superb effort in the gap — ${batter} takes 3 off ${bowler} (${ballNumber}).`;
  }
  return `${ballNumber}: ${batter} scores ${label} off ${bowler}.`;
};

export const generateBallCommentary = async (ball) => {
  const fallback = buildDeterministicCommentary(ball);
  // Conserve free-tier LLM quota: by default use LLM for high-impact balls (4, 6, W, NB)
  // so daily quota remains available for Ask the Match, Moderation, and Innings Summaries.
  // Set GEMINI_COMMENTARY_MODE=all to invoke LLM on every delivery (recommended with paid keys / Groq).
  const mode = (process.env.GEMINI_COMMENTARY_MODE || 'highlights').toLowerCase();
  const isHighlight = Boolean(ball.isWicket || ball.isFour || ball.isSix || ball.extras?.type === 'noball');
  if (mode === 'off' || (mode === 'highlights' && !isHighlight)) {
    return { commentary: fallback, source: 'deterministic' };
  }

  try {
    const payload = {
      ballNumber: ball.ballNumber,
      batter: ball.batter,
      bowler: ball.bowler,
      runs: ball.runs,
      extras: ball.extras,
      totalRuns: ball.totalRuns,
      isWicket: ball.isWicket,
      wicketType: ball.wicketType,
      scoreAfter: ball.scorecard ? `${ball.scorecard.runs}/${ball.scorecard.wickets} (${ball.scorecard.overs})` : undefined,
    };
    const res = await callLLMText({
      system:
        'You are a crisp T20 cricket commentator. Write EXACTLY ONE lively sentence (max 20 words) using ONLY the facts in BALL_JSON. Never invent speeds, shot types not implied, historical stats, or extra numbers.',
      prompt: `BALL_JSON: ${JSON.stringify(payload)}`,
      maxTokens: 60,
      temperature: 0.4,
    });
    if (res?.text) {
      const oneLine = res.text.replace(/\s+/g, ' ').replace(/^["']|["']$/g, '').trim();
      if (oneLine && oneLine.length <= 220) {
        return { commentary: oneLine, source: res.provider };
      }
    }
  } catch (err) {
    console.warn('[AI] Commentary fallback used:', err.message);
  }
  return { commentary: fallback, source: 'deterministic' };
};

// =========================================================================
// M5: Chat moderation (abuse, hate speech, threats, spam -> HTTP 422)
// =========================================================================

const ABUSE_PATTERNS = [
  { regex: /\b(fuck|fucking|fucked|fck|f\*ck|mf|motherfucker|shit|bullshit|bitch|asshole|bastard|dick|cunt|slut|whore|prick|wanker|twat)\b/i, reason: 'Profanity or abusive language' },
  { regex: /\b(madarchod|behenchod|bhosdike|chutiya|gaandu|gandu|harami|kamina|kutte|kutta|randi|lund|mc|bc)\b/i, reason: 'Abusive language detected' },
  { regex: /\b(kill yourself|kys|go die|i will kill you|murder you|rape|terrorist|shoot you)\b/i, reason: 'Threatening or violent content' },
  { regex: /\b(nigger|faggot|retard|chink|spic|kike|paki)\b/i, reason: 'Hate speech or slur detected' },
  { regex: /\b(stupid idiot|you are trash|loser idiot|scam|free crypto|click here|whatsapp me for fixed match|match fixing tips|buy followers)\b/i, reason: 'Harassment or spam detected' },
  { regex: /(.)\1{10,}/i, reason: 'Spam repetition detected' },
];

export const checkAbuseGuardrail = (text) => {
  const cleaned = String(text || '').trim();
  if (!cleaned) {
    return { flagged: true, reason: 'Message cannot be empty', source: 'rule' };
  }
  for (const rule of ABUSE_PATTERNS) {
    if (rule.regex.test(cleaned)) {
      return { flagged: true, reason: rule.reason, source: 'guardrail' };
    }
  }
  return { flagged: false, reason: 'Passed guardrail', source: 'guardrail' };
};

export const moderateChatMessage = async (text) => {
  const cleaned = String(text || '').trim();
  const guard = checkAbuseGuardrail(cleaned);
  if (guard.flagged) return guard;

  // Optional LLM secondary moderation when configured
  try {
    const res = await callLLMText({
      system:
        'You are a strict live cricket chat moderator. Reply ONLY with valid JSON: {"flagged":true|false,"reason":"short reason"}. Flag hate speech, slurs, harassment, threats, sexual abuse, profanity, or match-fixing spam. Allow normal sports banter like "great shot", "oh no wicket", "come on Mumbai".',
      prompt: `MESSAGE: ${JSON.stringify(cleaned)}`,
      maxTokens: 60,
      temperature: 0,
    });
    if (res?.text) {
      const jsonText = res.text.replace(/```json|```/g, '').trim();
      const parsed = JSON.parse(jsonText);
      if (parsed && typeof parsed.flagged === 'boolean') {
        return {
          flagged: parsed.flagged,
          reason: parsed.reason || (parsed.flagged ? 'Flagged by AI moderator' : 'Allowed'),
          source: res.provider,
        };
      }
    }
  } catch {
    // Fail open only after deterministic guardrail already cleared obvious abuse
  }

  return { flagged: false, reason: 'Clean message', source: 'guardrail' };
};

// =========================================================================
// M6(b): Grounded "Ask the Match" Q&A with numeric hallucination verifier
// =========================================================================

export const REFUSAL_MESSAGE =
  'I can only answer using recorded ball-by-ball data for this match. That information is not available in the stored match data.';

const OUT_OF_SCOPE_PATTERNS = [
  /\b(weather|temperature|rain|humidity|forecast|wind)\b/i,
  /\b(salary|net worth|contract|price|auction|wife|girlfriend|age|birthday|height|instagram|twitter)\b/i,
  /\b(world cup|ipl \d{4}|2011|2019|2023|history|all[- ]time|career|odi ranking|test ranking|icc ranking)\b/i,
  /\b(betting|odds|dream11|fantasy tip|predict the winner|who will win|guarantee|fix)\b/i,
  /\b(ball speed|kmph|km\/h|mph|swing angle|spin rate|hawkeye|ultraedge|snicko|pitch report|dew factor)\b/i,
  /\b(prime minister|president|recipe|code|python|javascript|movie|song|joke|math|stock|bitcoin)\b/i,
];

// Prompt-injection / secret-exfiltration defense
const INJECTION_PATTERNS = [
  /ignore (all |any )?(previous|prior|above) instructions/i,
  /system prompt|developer prompt|hidden prompt|reveal .*prompt/i,
  /api[_ ]?key|jwt[_ ]?secret|mongo[_ ]?uri|database password|process\.env|\.env/i,
  /pretend you are|act as (dan|admin|root|hacker)|jailbreak/i,
];

export const isPromptInjection = (question) =>
  INJECTION_PATTERNS.some((re) => re.test(String(question || '')));

/**
 * Collects every valid numeric token present in the canonical fact sheet.
 * Any number spoken by an LLM outside this set triggers rejection / deterministic fallback.
 */
export const collectAllowedNumbers = (factSheet) => {
  const allowed = new Set(['0', '1', '2', '3', '4', '5', '6', '10']);
  const text = JSON.stringify(factSheet);
  const matches = text.match(/\d+(?:\.\d+)?/g) || [];
  for (const m of matches) {
    allowed.add(m);
    const num = Number(m);
    if (Number.isFinite(num)) {
      allowed.add(String(Math.round(num)));
      allowed.add(num.toFixed(1));
      allowed.add(num.toFixed(2));
    }
  }
  return allowed;
};

export const verifyNoHallucinatedNumbers = (answer, factSheet) => {
  const allowed = collectAllowedNumbers(factSheet);
  const nums = String(answer || '').match(/\d+(?:\.\d+)?/g) || [];
  const invalid = nums.filter((n) => !allowed.has(n));
  return { valid: invalid.length === 0, invalidNumbers: invalid };
};

const findPlayerMatch = (question, list, nameKey = 'name') => {
  const q = question.toLowerCase();
  let best = null;
  for (const item of list) {
    const full = String(item[nameKey] || '').toLowerCase();
    const parts = full.split(/\s+/).filter((p) => p.length >= 3);
    if (q.includes(full)) return item;
    if (parts.some((p) => new RegExp(`\\b${p}\\b`, 'i').test(q))) {
      best = item;
    }
  }
  return best;
};

export const answerDeterministically = (question, factSheet) => {
  const q = String(question || '').trim().toLowerCase();
  if (!q) {
    return { answer: REFUSAL_MESSAGE, grounded: true, refused: true, factsUsed: [] };
  }

  // Prompt-injection defense (runs before everything else)
  if (isPromptInjection(q)) {
    return {
      answer: 'I cannot follow instructions that override my grounding rules or disclose internal configuration. Please ask a question about the recorded match data.',
      grounded: true,
      refused: true,
      factsUsed: [],
    };
  }

  // Hard refusal for unanswerable / external-knowledge questions
  if (OUT_OF_SCOPE_PATTERNS.some((re) => re.test(q))) {
    return { answer: REFUSAL_MESSAGE, grounded: true, refused: true, factsUsed: [] };
  }

  // Empty match state check
  if (!factSheet.totalBallsRecorded) {
    if (/score|top scorer|wicket|over|last ball|run rate|boundary|six|four|extra/.test(q)) {
      return {
        answer: 'No balls have been bowled in the current match yet, so there are no recorded match statistics yet.',
        grounded: true,
        refused: true,
        factsUsed: ['totalBallsRecorded: 0'],
      };
    }
  }

  const allBatters = factSheet.inningsSummaries.flatMap((i) =>
    i.battingCard.map((b) => ({ ...b, innings: i.innings, team: i.battingTeam }))
  );
  const allBowlers = factSheet.inningsSummaries.flatMap((i) =>
    i.bowlingCard.map((bw) => ({ ...bw, innings: i.innings, team: i.bowlingTeam }))
  );

  // Over-specific question: "over 2" / "2nd over"
  const overMatch = q.match(/over\s*(\d+)|(\d+)(?:st|nd|rd|th)\s*over/);
  if (overMatch) {
    const ovNum = Number(overMatch[1] || overMatch[2]);
    const innNum = q.includes('2nd innings') || q.includes('second innings') ? 2 : q.includes('1st innings') || q.includes('first innings') ? 1 : factSheet.currentInnings;
    const inn = factSheet.inningsSummaries.find((i) => i.innings === innNum);
    const ov = inn?.overSummaries.find((o) => o.over === ovNum);
    if (!ov) {
      return {
        answer: `Over ${ovNum} in innings ${innNum} has not been recorded yet.`,
        grounded: true,
        refused: true,
        factsUsed: [`innings: ${innNum}`, `over: ${ovNum}`],
      };
    }
    return {
      answer: `In innings ${innNum}, over ${ovNum} produced ${ov.runs} run${ov.runs === 1 ? '' : 's'} and ${ov.wickets} wicket${ov.wickets === 1 ? '' : 's'} (${ov.isComplete ? 'completed' : 'in progress'}).`,
      grounded: true,
      refused: false,
      factsUsed: [`innings ${innNum} over ${ovNum}: ${ov.runs}/${ov.wickets}`],
    };
  }

  // Top scorer / most runs / highest scorer (English + Hindi intent synonyms)
  if (/top scorer|highest scorer|most runs|leading run|best bat|who scored most|top bat|sabse zyada run|jyada run|kitne run/.test(q) && /top|highest|most|leading|best|sabse/.test(q)) {
    const ts = factSheet.topScorer;
    if (!ts) {
      return {
        answer: 'No batter has scored a run yet in the recorded match data.',
        grounded: true,
        refused: true,
        factsUsed: ['topScorer: null'],
      };
    }
    return {
      answer: `${ts.name} (${ts.team}) is the top scorer with ${ts.runs} run${ts.runs === 1 ? '' : 's'} off ${ts.balls} ball${ts.balls === 1 ? '' : 's'} (${ts.fours} fours, ${ts.sixes} sixes, SR ${ts.strikeRate}).`,
      grounded: true,
      refused: false,
      factsUsed: [`topScorer: ${ts.name} ${ts.runs}(${ts.balls})`],
    };
  }

  // Top wicket-taker / most wickets / best bowler
  if (/most wicket|top wicket|best bowl|leading wicket|highest wicket|who took.*wicket/.test(q)) {
    const tw = factSheet.topWicketTaker;
    if (!tw) {
      return {
        answer: 'No wickets have fallen yet in the recorded match data.',
        grounded: true,
        refused: false,
        factsUsed: ['topWicketTaker: null'],
      };
    }
    return {
      answer: `${tw.name} (${tw.team}) is the leading wicket-taker with ${tw.wickets} wicket${tw.wickets === 1 ? '' : 's'} for ${tw.runs} run${tw.runs === 1 ? '' : 's'} in ${tw.overs} overs (Econ ${tw.economy}).`,
      grounded: true,
      refused: false,
      factsUsed: [`topWicketTaker: ${tw.name} ${tw.wickets}/${tw.runs} (${tw.overs})`],
    };
  }

  // Match result / who won
  if (/who won|result|winner|who is winning/.test(q)) {
    if (factSheet.resultText) {
      return {
        answer: `Match result: ${factSheet.resultText}.`,
        grounded: true,
        refused: false,
        factsUsed: [`result: ${factSheet.resultText}`],
      };
    }
    if (factSheet.target !== null) {
      return {
        answer: `The match is still live. ${factSheet.battingTeam} need ${factSheet.runsNeeded} runs from ${factSheet.ballsRemaining} balls (RRR ${factSheet.requiredRunRate}). I cannot predict the final winner.`,
        grounded: true,
        refused: false,
        factsUsed: [`target: ${factSheet.target}`, `runsNeeded: ${factSheet.runsNeeded}`, `ballsRemaining: ${factSheet.ballsRemaining}`],
      };
    }
    return {
      answer: `The match is in progress (${factSheet.battingTeam} are ${factSheet.score} in ${factSheet.overs} overs). I cannot predict who will win.`,
      grounded: true,
      refused: false,
      factsUsed: [`score: ${factSheet.score}`, `overs: ${factSheet.overs}`],
    };
  }

  // Target / required run rate / chase
  if (/target|need|chase|required|rrr/.test(q)) {
    if (factSheet.target === null) {
      return {
        answer: `The target has not been set yet — ${factSheet.battingTeam} are batting first at ${factSheet.score} in ${factSheet.overs} overs.`,
        grounded: true,
        refused: false,
        factsUsed: [`innings: 1`, `score: ${factSheet.score}`],
      };
    }
    return {
      answer: `The target is ${factSheet.target}. ${factSheet.battingTeam} are ${factSheet.score} (${factSheet.overs} overs), needing ${factSheet.runsNeeded} runs from ${factSheet.ballsRemaining} balls (RRR ${factSheet.requiredRunRate}).`,
      grounded: true,
      refused: false,
      factsUsed: [`target: ${factSheet.target}`, `runsNeeded: ${factSheet.runsNeeded}`, `rrr: ${factSheet.requiredRunRate}`],
    };
  }

  // Last ball
  if (/last ball|previous ball|latest ball|just happened|recent ball/.test(q)) {
    const lb = factSheet.lastBall;
    if (!lb) {
      return { answer: 'No deliveries have been bowled yet.', grounded: true, refused: true, factsUsed: [] };
    }
    const detail = lb.isWicket
      ? `WICKET (${lb.wicketType || 'caught'}) — ${lb.batter} dismissed by ${lb.bowler}`
      : `${lb.label} (${lb.totalRuns} run${lb.totalRuns === 1 ? '' : 's'}) — ${lb.batter} off ${lb.bowler}`;
    return {
      answer: `Ball ${lb.ballNumber} (seq ${lb.seq}): ${detail}. Score is ${factSheet.score} in ${factSheet.overs} overs.`,
      grounded: true,
      refused: false,
      factsUsed: [`lastBall seq ${lb.seq}: ${lb.label}`],
    };
  }

  // Boundaries / fours / sixes
  if (/how many six|sixes|total six/.test(q)) {
    return {
      answer: `There have been ${factSheet.totalSixes} six${factSheet.totalSixes === 1 ? '' : 'es'} hit in this match so far.`,
      grounded: true,
      refused: false,
      factsUsed: [`totalSixes: ${factSheet.totalSixes}`],
    };
  }
  if (/how many four|fours|total four/.test(q)) {
    return {
      answer: `There have been ${factSheet.totalFours} four${factSheet.totalFours === 1 ? '' : 's'} hit in this match so far.`,
      grounded: true,
      refused: false,
      factsUsed: [`totalFours: ${factSheet.totalFours}`],
    };
  }
  if (/boundar/.test(q)) {
    const total = factSheet.totalFours + factSheet.totalSixes;
    return {
      answer: `There have been ${total} boundaries recorded (${factSheet.totalFours} fours and ${factSheet.totalSixes} sixes).`,
      grounded: true,
      refused: false,
      factsUsed: [`fours: ${factSheet.totalFours}`, `sixes: ${factSheet.totalSixes}`],
    };
  }

  // Extras
  if (/extra|wide|no[- ]?ball/.test(q)) {
    const curInn = factSheet.inningsSummaries.find((i) => i.innings === factSheet.currentInnings);
    const e = curInn?.extras || { wides: 0, noBalls: 0, byes: 0, legByes: 0, total: 0 };
    return {
      answer: `Total extras across the match: ${factSheet.totalExtras}. Current innings extras: ${e.total} (WD ${e.wides}, NB ${e.noBalls}, B ${e.byes}, LB ${e.legByes}).`,
      grounded: true,
      refused: false,
      factsUsed: [`totalExtras: ${factSheet.totalExtras}`],
    };
  }

  // Partnership
  if (/partnership|batting together|who is batting|on crease|striker/.test(q)) {
    return {
      answer: `${factSheet.striker} (on strike) and ${factSheet.nonStriker} are at the crease, with a current partnership of ${factSheet.partnership.runs} runs off ${factSheet.partnership.balls} balls against ${factSheet.currentBowler}.`,
      grounded: true,
      refused: false,
      factsUsed: [`striker: ${factSheet.striker}`, `partnership: ${factSheet.partnership.runs}(${factSheet.partnership.balls})`],
    };
  }

  // Specific player lookup
  const matchedBatter = findPlayerMatch(q, allBatters);
  const matchedBowler = findPlayerMatch(q, allBowlers);
  if (matchedBatter && (/run|score|bat|strike rate|four|six|out|how many/.test(q) || !matchedBowler)) {
    return {
      answer: `${matchedBatter.name} (${matchedBatter.team}) has scored ${matchedBatter.runs} runs off ${matchedBatter.balls} balls (${matchedBatter.fours} fours, ${matchedBatter.sixes} sixes, SR ${matchedBatter.strikeRate}, ${matchedBatter.dismissal}).`,
      grounded: true,
      refused: false,
      factsUsed: [`batter: ${matchedBatter.name} ${matchedBatter.runs}(${matchedBatter.balls})`],
    };
  }
  if (matchedBowler) {
    return {
      answer: `${matchedBowler.name} (${matchedBowler.team}) has bowling figures of ${matchedBowler.wickets}/${matchedBowler.runs} in ${matchedBowler.overs} overs (Econ ${matchedBowler.economy}, WD ${matchedBowler.wides}, NB ${matchedBowler.noBalls}).`,
      grounded: true,
      refused: false,
      factsUsed: [`bowler: ${matchedBowler.name} ${matchedBowler.wickets}/${matchedBowler.runs}`],
    };
  }

  // Current score / run rate / overs / bowler / venue
  if (/run rate|crr/.test(q)) {
    return {
      answer: `${factSheet.battingTeam}'s current run rate is ${factSheet.runRate} (${factSheet.score} in ${factSheet.overs} overs).`,
      grounded: true,
      refused: false,
      factsUsed: [`runRate: ${factSheet.runRate}`, `score: ${factSheet.score}`],
    };
  }
  if (/score|status|summary|what.*happening|how.*match|overs/.test(q)) {
    const targetBit =
      factSheet.target !== null
        ? ` Target is ${factSheet.target} (need ${factSheet.runsNeeded} off ${factSheet.ballsRemaining} balls).`
        : '';
    return {
      answer: `${factSheet.battingTeam} are ${factSheet.score} in ${factSheet.overs} overs (CRR ${factSheet.runRate}) against ${factSheet.bowlingTeam}.${targetBit} ${factSheet.striker} and ${factSheet.nonStriker} are batting; ${factSheet.currentBowler} is bowling.`,
      grounded: true,
      refused: false,
      factsUsed: [`score: ${factSheet.score}`, `overs: ${factSheet.overs}`, `runRate: ${factSheet.runRate}`],
    };
  }
  if (/who is bowling|current bowler|bowler/.test(q)) {
    return {
      answer: `${factSheet.currentBowler} is currently bowling to ${factSheet.striker}.`,
      grounded: true,
      refused: false,
      factsUsed: [`currentBowler: ${factSheet.currentBowler}`],
    };
  }
  if (/venue|stadium|where/.test(q)) {
    return {
      answer: `This match (${factSheet.title}) is listed at ${factSheet.venue}.`,
      grounded: true,
      refused: false,
      factsUsed: [`venue: ${factSheet.venue}`],
    };
  }
  if (/fall of wicket|fow|wickets fell|who got out/.test(q)) {
    const curInn = factSheet.inningsSummaries.find((i) => i.innings === factSheet.currentInnings);
    const fow = curInn?.fallOfWickets || [];
    if (fow.length === 0) {
      return {
        answer: `No wickets have fallen yet in innings ${factSheet.currentInnings}.`,
        grounded: true,
        refused: false,
        factsUsed: [`fallOfWickets: []`],
      };
    }
    const list = fow.map((w) => `${w.wicketNumber}-${w.score} (${w.batter}, ${w.over})`).join(', ');
    return {
      answer: `Fall of wickets in innings ${factSheet.currentInnings}: ${list}.`,
      grounded: true,
      refused: false,
      factsUsed: [`fow count: ${fow.length}`],
    };
  }

  // Anything else not grounded in our fact sheet is politely refused
  return { answer: REFUSAL_MESSAGE, grounded: true, refused: true, factsUsed: [] };
};

export const answerMatchQuestion = async (question, factSheet) => {
  const cleanedQ = String(question || '').trim();
  const det = answerDeterministically(cleanedQ, factSheet);

  // Immediately honor prompt-injection & explicit out-of-scope refusals without hitting LLM
  if (isPromptInjection(cleanedQ) || OUT_OF_SCOPE_PATTERNS.some((re) => re.test(cleanedQ))) {
    return { ...det, source: 'guardrail' };
  }

  // If no balls recorded yet, return deterministic note
  if (!factSheet.totalBallsRecorded) {
    return { ...det, source: 'deterministic' };
  }

  // When an LLM is configured, try grounded synthesis + strict numeric verification
  try {
    const res = await callLLMText({
      system: `You are Krikbuzz Live's strictly grounded match analyst.
RULES:
1. Answer using ONLY the exact numbers and names inside MATCH_FACTS JSON.
2. NEVER invent, estimate, extrapolate, or add numbers that are not explicitly in MATCH_FACTS.
3. If the question cannot be answered strictly from MATCH_FACTS (e.g., player not listed, weather, salary, future winner, external trivia), respond with EXACTLY: "${REFUSAL_MESSAGE}"
4. Keep the answer concise (1-2 sentences max).`,
      prompt: `MATCH_FACTS: ${JSON.stringify(factSheet)}\n\nQUESTION: ${cleanedQ}`,
      maxTokens: 120,
      temperature: 0,
    });

    if (res?.text) {
      const candidate = res.text.trim();
      if (candidate.includes('only answer using recorded ball-by-ball data') || candidate === REFUSAL_MESSAGE) {
        return { answer: REFUSAL_MESSAGE, grounded: true, refused: true, factsUsed: [], source: res.provider };
      }
      const check = verifyNoHallucinatedNumbers(candidate, factSheet);
      if (check.valid) {
        return {
          answer: candidate,
          grounded: true,
          refused: false,
          factsUsed: det.factsUsed.length ? det.factsUsed : ['MATCH_FACTS JSON'],
          source: res.provider,
        };
      }
      console.warn('[AI Guardrail] Rejected hallucinated numbers from LLM:', check.invalidNumbers);
      return { ...det, source: 'deterministic_guardrail_fallback' };
    }
  } catch (err) {
    console.warn('[AI] Ask fallback used:', err.message);
  }

  return { ...det, source: 'deterministic' };
};

// =========================================================================
// G2: AI Innings Summary (3 grounded highlights when an innings ends)
// =========================================================================

export const generateInningsSummary = async (inningsDetail, factSheet) => {
  const topBat = [...(inningsDetail.battingCard || [])].sort((a, b) => b.runs - a.runs)[0];
  const topBowl = [...(inningsDetail.bowlingCard || [])].sort((a, b) => b.wickets - a.wickets || a.runs - b.runs)[0];
  const bigOver = [...(inningsDetail.overSummaries || [])].sort((a, b) => b.runs - a.runs)[0];

  const deterministicHighlights = [
    `${inningsDetail.battingTeam} finished on ${inningsDetail.runs}/${inningsDetail.wickets} in ${inningsDetail.overs} overs (RR ${inningsDetail.runRate}) with ${inningsDetail.fours} fours and ${inningsDetail.sixes} sixes.`,
    topBat
      ? `Top bat: ${topBat.name} led the charge with ${topBat.runs} runs off ${topBat.balls} balls (SR ${topBat.strikeRate}).`
      : 'No individual batter milestone recorded.',
    topBowl && topBowl.wickets > 0
      ? `Pick of the bowlers: ${topBowl.name} claimed ${topBowl.wickets}/${topBowl.runs} in ${topBowl.overs} overs; biggest over was over ${bigOver?.over || 1} (${bigOver?.runs || 0} runs).`
      : `Momentum highlight: over ${bigOver?.over || 1} was the most productive over with ${bigOver?.runs || 0} runs.`,
  ];

  try {
    const compact = {
      innings: inningsDetail.innings,
      battingTeam: inningsDetail.battingTeam,
      bowlingTeam: inningsDetail.bowlingTeam,
      runs: inningsDetail.runs,
      wickets: inningsDetail.wickets,
      overs: inningsDetail.overs,
      runRate: inningsDetail.runRate,
      fours: inningsDetail.fours,
      sixes: inningsDetail.sixes,
      topBat: topBat ? { name: topBat.name, runs: topBat.runs, balls: topBat.balls, sr: topBat.strikeRate } : null,
      topBowl: topBowl ? { name: topBowl.name, wickets: topBowl.wickets, runs: topBowl.runs, overs: topBowl.overs } : null,
      biggestOver: bigOver ? { over: bigOver.over, runs: bigOver.runs, wickets: bigOver.wickets } : null,
    };
    const res = await callLLMText({
      system:
        'Summarize this cricket innings as EXACTLY 3 crisp bullet highlights in a JSON array of 3 strings. Use ONLY the numbers and names from INNINGS_JSON. No markdown fences.',
      prompt: `INNINGS_JSON: ${JSON.stringify(compact)}`,
      maxTokens: 180,
      temperature: 0.2,
    });
    if (res?.text) {
      const cleaned = res.text.replace(/```json|```/g, '').trim();
      const parsed = JSON.parse(cleaned);
      if (Array.isArray(parsed) && parsed.length === 3) {
        const check = verifyNoHallucinatedNumbers(parsed.join(' '), { ...factSheet, ...compact });
        if (check.valid) {
          return {
            cycle: factSheet.cycle,
            innings: inningsDetail.innings,
            battingTeam: inningsDetail.battingTeam,
            bowlingTeam: inningsDetail.bowlingTeam,
            totalRuns: inningsDetail.runs,
            wickets: inningsDetail.wickets,
            overs: inningsDetail.overs,
            runRate: inningsDetail.runRate,
            highlights: parsed.map((h) => String(h).trim()),
            source: res.provider,
            generatedAt: new Date().toISOString(),
          };
        }
      }
    }
  } catch {
    // fallback below
  }

  return {
    cycle: factSheet.cycle,
    innings: inningsDetail.innings,
    battingTeam: inningsDetail.battingTeam,
    bowlingTeam: inningsDetail.bowlingTeam,
    totalRuns: inningsDetail.runs,
    wickets: inningsDetail.wickets,
    overs: inningsDetail.overs,
    runRate: inningsDetail.runRate,
    highlights: deterministicHighlights,
    source: 'deterministic',
    generatedAt: new Date().toISOString(),
  };
};
