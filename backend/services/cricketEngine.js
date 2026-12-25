/**
 * Pure deterministic cricket engine for Krikbuzz Live.
 * Handles delivery generation, accurate overs/run-rate math, strike rotation,
 * batting/bowling cards, fall of wickets, and canonical AI fact sheets.
 */

export const DEFAULT_MATCHES = [
  {
    id: 'demo',
    title: 'Mumbai Mavericks vs Bengaluru Blazers',
    subtitle: 'Always-Live Demo · T5 Express',
    venue: 'M. Chinnaswamy Stadium, Bengaluru',
    format: 'T5 Express',
    totalOvers: Number(process.env.DEMO_OVERS) > 0 ? Number(process.env.DEMO_OVERS) : 5,
    status: 'live',
    teamA: {
      name: 'Mumbai Mavericks',
      shortName: 'MUM',
      color: '#3b82f6',
      players: [
        'Rohit Verma',
        'Ishan Kapoor',
        'Surya Deshmukh',
        'Tilak Nair',
        'Hardik Kulkarni',
        'Tim Brooks',
        'Rohan Chahar',
        'Jasprit Bedi',
        'Arjun Malik',
        'Kunal Patel',
        'Akash Madhwal',
      ],
    },
    teamB: {
      name: 'Bengaluru Blazers',
      shortName: 'BLR',
      color: '#ef4444',
      players: [
        'Virat Sharma',
        'Dev Padikkal',
        'Rajat Menon',
        'Glenn Foster',
        'Dinesh Rao',
        'Mahipal Shetty',
        'Wanindu Silva',
        'Harshal Joshi',
        'Mohammed Siraj',
        'Yash Dayal',
        'Vijay Kumar',
      ],
    },
    tossWinner: 'Mumbai Mavericks',
    tossDecision: 'bat',
    cycle: 1,
    currentInnings: 1,
    lastSeq: 0,
    isPaused: false,
    loopForever: true,
    inningsSummaries: [],
  },
  {
    id: 'chennai-kolkata',
    title: 'Chennai Kings vs Kolkata Knights',
    subtitle: 'Premier T20 · Evening Fixture',
    venue: 'MA Chidambaram Stadium, Chennai',
    format: 'T20',
    totalOvers: 20,
    status: 'upcoming',
    teamA: {
      name: 'Chennai Kings',
      shortName: 'CHE',
      color: '#eab308',
      players: [
        'Ruturaj Joshi',
        'Devon Reid',
        'Ajinkya Kulkarni',
        'Shivam Dube',
        'Ravindra Jadeja',
        'MS Rathore',
        'Moeen Khan',
        'Deepak Chahar',
        'Tushar Deshpande',
        'Matheesha Silva',
        'Maheesh Perera',
      ],
    },
    teamB: {
      name: 'Kolkata Knights',
      shortName: 'KOL',
      color: '#a855f7',
      players: [
        'Sunil Narine',
        'Phil Carter',
        'Shreyas Iyer',
        'Nitish Rana',
        'Rinku Singh',
        'Andre Russell',
        'Venkatesh Iyer',
        'Varun Chakravarthy',
        'Harshit Rana',
        'Mitchell Grant',
        'Vaibhav Arora',
      ],
    },
    tossWinner: '',
    tossDecision: 'bat',
    cycle: 1,
    currentInnings: 1,
    lastSeq: 0,
    isPaused: true,
    loopForever: false,
    inningsSummaries: [],
  },
];

export const formatOvers = (legalBalls) => {
  const safe = Math.max(0, Math.floor(legalBalls || 0));
  return `${Math.floor(safe / 6)}.${safe % 6}`;
};

export const calcRunRate = (runs, legalBalls) => {
  if (!legalBalls || legalBalls <= 0) return 0;
  return Number(((runs * 6) / legalBalls).toFixed(2));
};

export const getInningsTeams = (match, innings) => {
  if (innings === 1) {
    return { batting: match.teamA, bowling: match.teamB };
  }
  return { batting: match.teamB, bowling: match.teamA };
};

const initBatterRow = (name) => ({
  name,
  runs: 0,
  balls: 0,
  fours: 0,
  sixes: 0,
  strikeRate: 0,
  isOut: false,
  dismissal: 'not out',
});

const initBowlerRow = (name) => ({
  name,
  legalBalls: 0,
  overs: '0.0',
  maidens: 0,
  runs: 0,
  wickets: 0,
  wides: 0,
  noBalls: 0,
  economy: 0,
});

const getBowlerForOver = (bowlingTeam, overNumber) => {
  // Prefer dedicated bowlers (tail 5 players) and never bowl consecutive overs
  const players = bowlingTeam.players;
  const pool = players.slice(6); // 5 bowlers
  const idx = (overNumber - 1) % pool.length;
  return pool[idx];
};

const computeInningsState = (match, inningsBalls, inningsNumber, target = null) => {
  const { batting, bowling } = getInningsTeams(match, inningsNumber);
  const totalOvers = match.totalOvers || 5;
  const maxLegalBalls = totalOvers * 6;

  let totalRuns = 0;
  let wickets = 0;
  let legalBalls = 0;
  const extras = { wides: 0, noBalls: 0, byes: 0, legByes: 0, total: 0 };

  const battersMap = new Map();
  const battingOrder = [];
  const ensureBatter = (name) => {
    if (!battersMap.has(name)) {
      const row = initBatterRow(name);
      battersMap.set(name, row);
      battingOrder.push(name);
    }
    return battersMap.get(name);
  };

  const bowlersMap = new Map();
  const bowlingOrder = [];
  const ensureBowler = (name) => {
    if (!bowlersMap.has(name)) {
      const row = initBowlerRow(name);
      bowlersMap.set(name, row);
      bowlingOrder.push(name);
    }
    return bowlersMap.get(name);
  };

  const fallOfWickets = [];
  const overRunsMap = new Map();
  const overBallsMap = new Map();

  let striker = batting.players[0];
  let nonStriker = batting.players[1];
  let nextBatterIdx = 2;
  let pendingFreeHit = false;
  let partnershipRuns = 0;
  let partnershipBalls = 0;
  let currentBowler = getBowlerForOver(bowling, 1);

  ensureBatter(striker);
  ensureBatter(nonStriker);

  const overRunsByBowler = new Map();

  for (const ball of inningsBalls) {
    const bStriker = ensureBatter(ball.batter || striker);
    const bNonStriker = ensureBatter(ball.nonStriker || nonStriker);
    void bNonStriker;
    const bBowler = ensureBowler(ball.bowler || currentBowler);
    currentBowler = ball.bowler || currentBowler;

    const batRuns = Number(ball.runs || 0);
    const extType = ball.extras?.type || null;
    const extRuns = Number(ball.extras?.runs || 0);
    const totalBallRuns = Number(ball.totalRuns ?? batRuns + extRuns);
    const isLegal = ball.isLegal !== undefined ? Boolean(ball.isLegal) : extType !== 'wide' && extType !== 'noball';

    totalRuns += totalBallRuns;
    partnershipRuns += totalBallRuns;

    const ovKey = ball.over;
    overRunsMap.set(ovKey, (overRunsMap.get(ovKey) || 0) + totalBallRuns);
    if (!overBallsMap.has(ovKey)) overBallsMap.set(ovKey, []);
    overBallsMap.get(ovKey).push({
      seq: ball.seq,
      label: ball.label,
      totalRuns: totalBallRuns,
      isWicket: Boolean(ball.isWicket),
      isFour: Boolean(ball.isFour),
      isSix: Boolean(ball.isSix),
      isLegal,
    });

    // Extras tracking
    if (extType === 'wide') {
      extras.wides += extRuns;
      extras.total += extRuns;
      bBowler.wides += 1;
      bBowler.runs += totalBallRuns;
      pendingFreeHit = false; // Free hit carries over after a wide? In cricket, only re-bowled, simplified here keep safe
    } else if (extType === 'noball') {
      extras.noBalls += extRuns;
      extras.total += extRuns;
      bBowler.noBalls += 1;
      bBowler.runs += totalBallRuns;
      bStriker.runs += batRuns;
      bStriker.balls += 1;
      if (batRuns === 4) bStriker.fours += 1;
      if (batRuns === 6) bStriker.sixes += 1;
      pendingFreeHit = true;
    } else if (extType === 'bye') {
      extras.byes += extRuns;
      extras.total += extRuns;
      bStriker.balls += 1;
      partnershipBalls += 1;
      pendingFreeHit = false;
    } else if (extType === 'legbye') {
      extras.legByes += extRuns;
      extras.total += extRuns;
      bStriker.balls += 1;
      partnershipBalls += 1;
      pendingFreeHit = false;
    } else {
      bStriker.runs += batRuns;
      bStriker.balls += 1;
      partnershipBalls += 1;
      bBowler.runs += batRuns;
      if (batRuns === 4) bStriker.fours += 1;
      if (batRuns === 6) bStriker.sixes += 1;
      pendingFreeHit = false;
    }

    // Track runs conceded by bowler in this over for maiden detection
    const ovBowlerKey = `${ovKey}:${bBowler.name}`;
    const prevOvBowler = overRunsByBowler.get(ovBowlerKey) || { runs: 0, legalBalls: 0 };
    if (extType !== 'bye' && extType !== 'legbye') {
      prevOvBowler.runs += totalBallRuns;
    }
    if (isLegal) {
      legalBalls += 1;
      bBowler.legalBalls += 1;
      prevOvBowler.legalBalls += 1;
    }
    overRunsByBowler.set(ovBowlerKey, prevOvBowler);

    // Wicket handling
    if (ball.isWicket) {
      wickets += 1;
      const dismissedName = ball.dismissedBatter || bStriker.name;
      const dismissedRow = ensureBatter(dismissedName);
      dismissedRow.isOut = true;
      dismissedRow.dismissal = `${ball.wicketType || 'caught'} b ${bBowler.name}`;
      if (ball.wicketType !== 'run out') {
        bBowler.wickets += 1;
      }
      fallOfWickets.push({
        wicketNumber: wickets,
        score: totalRuns,
        over: formatOvers(legalBalls),
        batter: dismissedName,
        wicketType: ball.wicketType || 'caught',
      });
      partnershipRuns = 0;
      partnershipBalls = 0;

      if (nextBatterIdx < batting.players.length) {
        const incoming = batting.players[nextBatterIdx];
        nextBatterIdx += 1;
        ensureBatter(incoming);
        if (dismissedName === striker) {
          striker = incoming;
        } else {
          nonStriker = incoming;
        }
      }
    } else {
      // Strike rotation on odd runs (for wide, count bonus runs only; for others, total runs)
      const rotateRuns = extType === 'wide' ? Math.max(0, extRuns - 1) : extType === 'noball' ? batRuns : totalBallRuns;
      if (rotateRuns % 2 === 1) {
        const tmp = striker;
        striker = nonStriker;
        nonStriker = tmp;
      }
    }

    // End of over strike swap & next bowler selection
    if (isLegal && legalBalls % 6 === 0) {
      const tmp = striker;
      striker = nonStriker;
      nonStriker = tmp;
      const completedOver = Math.floor(legalBalls / 6);
      if (completedOver < totalOvers) {
        currentBowler = getBowlerForOver(bowling, completedOver + 1);
      }
    }
  }

  // Finalize maidens
  for (const [key, stat] of overRunsByBowler.entries()) {
    if (stat.legalBalls === 6 && stat.runs === 0) {
      const bowlerName = key.split(':').slice(1).join(':');
      if (bowlersMap.has(bowlerName)) {
        bowlersMap.get(bowlerName).maidens += 1;
      }
    }
  }

  const battingCard = battingOrder.map((name) => {
    const r = battersMap.get(name);
    return {
      ...r,
      strikeRate: r.balls > 0 ? Number(((r.runs * 100) / r.balls).toFixed(1)) : 0,
      onStrike: name === striker && !r.isOut,
      atCrease: (name === striker || name === nonStriker) && !r.isOut,
    };
  });

  const bowlingCard = bowlingOrder.map((name) => {
    const b = bowlersMap.get(name);
    return {
      ...b,
      overs: formatOvers(b.legalBalls),
      economy: b.legalBalls > 0 ? Number(((b.runs * 6) / b.legalBalls).toFixed(2)) : 0,
    };
  });

  const overSummaries = Array.from(overRunsMap.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([over, runs]) => {
      const obs = overBallsMap.get(over) || [];
      const overLegal = obs.filter((b) => b.isLegal).length;
      const overWickets = obs.filter((b) => b.isWicket).length;
      return {
        over,
        runs,
        wickets: overWickets,
        legalBalls: overLegal,
        isComplete: overLegal >= 6,
        balls: obs,
      };
    });

  const targetReached = target !== null && totalRuns >= target;
  const isComplete = targetReached || wickets >= 10 || legalBalls >= maxLegalBalls;
  const ballsRemaining = Math.max(0, maxLegalBalls - legalBalls);
  const runsNeeded = target !== null ? Math.max(0, target - totalRuns) : null;
  const requiredRunRate =
    target !== null && ballsRemaining > 0 && runsNeeded > 0
      ? Number(((runsNeeded * 6) / ballsRemaining).toFixed(2))
      : 0;

  return {
    innings: inningsNumber,
    battingTeam: batting.name,
    battingShort: batting.shortName,
    battingColor: batting.color,
    bowlingTeam: bowling.name,
    bowlingShort: bowling.shortName,
    bowlingColor: bowling.color,
    runs: totalRuns,
    wickets,
    legalBalls,
    overs: formatOvers(legalBalls),
    totalOvers,
    currentOver: Math.min(totalOvers, Math.floor(legalBalls / 6) + 1),
    ballInOver: legalBalls % 6,
    runRate: calcRunRate(totalRuns, legalBalls),
    target,
    runsNeeded,
    ballsRemaining,
    requiredRunRate,
    extras,
    striker,
    nonStriker,
    currentBowler: ensureBowler(currentBowler).name,
    nextBatterIdx,
    isFreeHit: pendingFreeHit,
    partnership: { runs: partnershipRuns, balls: partnershipBalls },
    battingCard,
    bowlingCard,
    fallOfWickets,
    overSummaries,
    fours: battingCard.reduce((s, b) => s + b.fours, 0),
    sixes: battingCard.reduce((s, b) => s + b.sixes, 0),
    recentBalls: inningsBalls.slice(-6).map((b) => ({
      seq: b.seq,
      label: b.label,
      totalRuns: b.totalRuns,
      isWicket: Boolean(b.isWicket),
      isFour: Boolean(b.isFour),
      isSix: Boolean(b.isSix),
      isLegal: Boolean(b.isLegal),
      ballNumber: b.ballNumber,
    })),
    isComplete,
    targetReached,
  };
};

export const computeScorecard = (match, allBalls = []) => {
  const cycle = match.cycle || 1;
  const cycleBalls = allBalls
    .filter((b) => (b.cycle || 1) === cycle)
    .sort((a, b) => a.seq - b.seq);

  const inn1Balls = cycleBalls.filter((b) => b.innings === 1);
  const inn2Balls = cycleBalls.filter((b) => b.innings === 2);

  const inn1 = computeInningsState(match, inn1Balls, 1, null);
  const hasInn2 = inn2Balls.length > 0 || inn1.isComplete;
  const target = inn1.runs + 1;
  const inn2 = hasInn2 ? computeInningsState(match, inn2Balls, 2, target) : null;

  const activeInnings = inn2 && (inn2Balls.length > 0 || inn1.isComplete) ? inn2 : inn1;
  const isMatchComplete = Boolean(inn1.isComplete && inn2 && inn2.isComplete);

  let resultText = null;
  if (isMatchComplete) {
    if (inn2.runs > inn1.runs) {
      const wktsLeft = 10 - inn2.wickets;
      resultText = `${inn2.battingTeam} won by ${wktsLeft} wicket${wktsLeft === 1 ? '' : 's'}`;
    } else if (inn1.runs > inn2.runs) {
      const margin = inn1.runs - inn2.runs;
      resultText = `${inn1.battingTeam} won by ${margin} run${margin === 1 ? '' : 's'}`;
    } else {
      resultText = 'Match Tied!';
    }
  }

  return {
    matchId: match.id,
    cycle,
    status: isMatchComplete ? 'completed' : match.status,
    currentInnings: activeInnings.innings,
    innings: activeInnings.innings,
    runs: activeInnings.runs,
    wickets: activeInnings.wickets,
    legalBalls: activeInnings.legalBalls,
    overs: activeInnings.overs,
    totalOvers: match.totalOvers || 5,
    currentOver: activeInnings.currentOver,
    runRate: activeInnings.runRate,
    battingTeam: activeInnings.battingTeam,
    battingShort: activeInnings.battingShort,
    bowlingTeam: activeInnings.bowlingTeam,
    bowlingShort: activeInnings.bowlingShort,
    target: activeInnings.target,
    runsNeeded: activeInnings.runsNeeded,
    ballsRemaining: activeInnings.ballsRemaining,
    requiredRunRate: activeInnings.requiredRunRate,
    striker: activeInnings.striker,
    nonStriker: activeInnings.nonStriker,
    currentBowler: activeInnings.currentBowler,
    isFreeHit: activeInnings.isFreeHit,
    partnership: activeInnings.partnership,
    recentBalls: activeInnings.recentBalls,
    lastSeq: allBalls.length > 0 ? allBalls[allBalls.length - 1].seq : match.lastSeq || 0,
    nextPredictionOver: activeInnings.isComplete
      ? activeInnings.innings === 1
        ? { innings: 2, over: 1 }
        : null
      : activeInnings.ballInOver === 0 && activeInnings.legalBalls < (match.totalOvers || 5) * 6
        ? { innings: activeInnings.innings, over: activeInnings.currentOver }
        : activeInnings.currentOver < (match.totalOvers || 5)
          ? { innings: activeInnings.innings, over: activeInnings.currentOver + 1 }
          : activeInnings.innings === 1
            ? { innings: 2, over: 1 }
            : null,
    isMatchComplete,
    resultText,
    inningsData: inn2 ? [inn1, inn2] : [inn1],
    activeInningsDetail: activeInnings,
  };
};

/**
 * Canonical fact sheet built strictly from stored balls for grounded AI answers & summaries.
 */
export const buildMatchFactSheet = (match, allBalls = []) => {
  const scorecard = computeScorecard(match, allBalls);
  const allBatters = [];
  const allBowlers = [];
  let totalFours = 0;
  let totalSixes = 0;
  let totalExtras = 0;

  for (const inn of scorecard.inningsData) {
    totalFours += inn.fours;
    totalSixes += inn.sixes;
    totalExtras += inn.extras.total;
    for (const b of inn.battingCard) {
      allBatters.push({ ...b, innings: inn.innings, team: inn.battingTeam });
    }
    for (const bw of inn.bowlingCard) {
      allBowlers.push({ ...bw, innings: inn.innings, team: inn.bowlingTeam });
    }
  }

  const topScorer = [...allBatters].sort((a, b) => b.runs - a.runs || a.balls - b.balls)[0] || null;
  const topWicketTaker =
    [...allBowlers].sort((a, b) => b.wickets - a.wickets || a.runs - b.runs)[0] || null;

  const cycleBalls = allBalls
    .filter((b) => (b.cycle || 1) === scorecard.cycle)
    .sort((a, b) => a.seq - b.seq);
  const lastBall = cycleBalls[cycleBalls.length - 1] || null;

  return {
    matchId: match.id,
    title: match.title,
    venue: match.venue,
    format: match.format,
    totalOvers: match.totalOvers,
    cycle: scorecard.cycle,
    status: scorecard.status,
    resultText: scorecard.resultText,
    currentInnings: scorecard.currentInnings,
    battingTeam: scorecard.battingTeam,
    bowlingTeam: scorecard.bowlingTeam,
    score: `${scorecard.runs}/${scorecard.wickets}`,
    runs: scorecard.runs,
    wickets: scorecard.wickets,
    overs: scorecard.overs,
    legalBalls: scorecard.legalBalls,
    runRate: scorecard.runRate,
    target: scorecard.target,
    runsNeeded: scorecard.runsNeeded,
    ballsRemaining: scorecard.ballsRemaining,
    requiredRunRate: scorecard.requiredRunRate,
    striker: scorecard.striker,
    nonStriker: scorecard.nonStriker,
    currentBowler: scorecard.currentBowler,
    partnership: scorecard.partnership,
    totalFours,
    totalSixes,
    totalExtras,
    topScorer: topScorer && topScorer.runs > 0 ? topScorer : null,
    topWicketTaker: topWicketTaker && topWicketTaker.wickets > 0 ? topWicketTaker : null,
    lastBall: lastBall
      ? {
          seq: lastBall.seq,
          ballNumber: lastBall.ballNumber,
          innings: lastBall.innings,
          over: lastBall.over,
          batter: lastBall.batter,
          bowler: lastBall.bowler,
          label: lastBall.label,
          runs: lastBall.runs,
          totalRuns: lastBall.totalRuns,
          extras: lastBall.extras,
          isWicket: lastBall.isWicket,
          wicketType: lastBall.wicketType,
        }
      : null,
    inningsSummaries: scorecard.inningsData.map((inn) => ({
      innings: inn.innings,
      battingTeam: inn.battingTeam,
      bowlingTeam: inn.bowlingTeam,
      runs: inn.runs,
      wickets: inn.wickets,
      overs: inn.overs,
      runRate: inn.runRate,
      fours: inn.fours,
      sixes: inn.sixes,
      extras: inn.extras,
      fallOfWickets: inn.fallOfWickets,
      overSummaries: inn.overSummaries.map((o) => ({
        over: o.over,
        runs: o.runs,
        wickets: o.wickets,
        isComplete: o.isComplete,
      })),
      battingCard: inn.battingCard.map((b) => ({
        name: b.name,
        runs: b.runs,
        balls: b.balls,
        fours: b.fours,
        sixes: b.sixes,
        strikeRate: b.strikeRate,
        isOut: b.isOut,
        dismissal: b.dismissal,
      })),
      bowlingCard: inn.bowlingCard.map((bw) => ({
        name: bw.name,
        overs: bw.overs,
        maidens: bw.maidens,
        runs: bw.runs,
        wickets: bw.wickets,
        economy: bw.economy,
        wides: bw.wides,
        noBalls: bw.noBalls,
      })),
    })),
    totalBallsRecorded: cycleBalls.length,
  };
};

const pickWeightedOutcome = (isFreeHit) => {
  const table = isFreeHit
    ? [
        { code: '0', w: 20 },
        { code: '1', w: 30 },
        { code: '2', w: 12 },
        { code: '4', w: 22 },
        { code: '6', w: 11 },
        { code: 'WD', w: 5 },
      ]
    : [
        { code: '0', w: 26 },
        { code: '1', w: 30 },
        { code: '2', w: 11 },
        { code: '3', w: 2 },
        { code: '4', w: 13 },
        { code: '6', w: 7 },
        { code: 'W', w: 6 },
        { code: 'WD', w: 3 },
        { code: 'NB', w: 1 },
        { code: 'LB', w: 1 },
      ];
  const total = table.reduce((s, item) => s + item.w, 0);
  let r = Math.random() * total;
  for (const item of table) {
    r -= item.w;
    if (r <= 0) return item.code;
  }
  return '1';
};

const WICKET_TYPES = ['caught', 'bowled', 'lbw', 'caught behind', 'stumped'];

const normalizeForcedOutcome = (raw) => {
  if (!raw) return null;
  const val = String(raw).trim().toUpperCase();
  const allowed = ['0', '1', '2', '3', '4', '6', 'W', 'WD', 'NB', 'B', 'LB'];
  if (allowed.includes(val)) return val;
  if (val === 'WIDE') return 'WD';
  if (val === 'NOBALL' || val === 'NO_BALL') return 'NB';
  if (val === 'WICKET' || val === 'OUT') return 'W';
  if (val === 'DOT') return '0';
  return null;
};

/**
 * Generates the next delivery for a match.
 * Returns { ball, nextCycle, inningsEnded, completedInnings, overCompleted, completedOver, matchCompleted, restartedCycle }.
 */
export const generateNextBall = (match, currentBalls, options = {}) => {
  const { forcedOutcome = null } = options;
  let cycle = match.cycle || 1;
  let restartedCycle = false;

  let sc = computeScorecard({ ...match, cycle }, currentBalls);

  // If the current match cycle is completed:
  // - demo / loopForever matches seamlessly start a new cycle while keeping seq strictly increasing!
  if (sc.isMatchComplete) {
    if (!match.loopForever && !options.allowRestart) {
      return { ball: null, matchCompleted: true, alreadyComplete: true };
    }
    cycle += 1;
    restartedCycle = true;
    sc = computeScorecard({ ...match, cycle }, currentBalls);
  }

  let innState = sc.activeInningsDetail;
  let innings = innState.innings;

  // Move to 2nd innings automatically if 1st innings just ended
  if (innState.isComplete && innings === 1) {
    innings = 2;
    const inn2Empty = computeInningsState({ ...match, cycle }, [], 2, innState.runs + 1);
    innState = inn2Empty;
  }

  const prevMaxSeq = currentBalls.reduce((m, b) => Math.max(m, Number(b.seq || 0)), match.lastSeq || 0);
  const seq = prevMaxSeq + 1;

  const outcomeCode = normalizeForcedOutcome(forcedOutcome) || pickWeightedOutcome(innState.isFreeHit);
  const over = Math.floor(innState.legalBalls / 6) + 1;
  const ballInOverBefore = innState.legalBalls % 6;

  let runs = 0;
  let extras = { type: null, runs: 0 };
  let isLegal = true;
  let isWicket = false;
  let wicketType = null;
  let dismissedBatter = null;
  let label = outcomeCode;

  switch (outcomeCode) {
    case '0':
    case '1':
    case '2':
    case '3':
    case '4':
    case '6':
      runs = Number(outcomeCode);
      break;
    case 'WD':
      extras = { type: 'wide', runs: 1 };
      isLegal = false;
      label = 'WD';
      break;
    case 'NB':
      extras = { type: 'noball', runs: 1 };
      isLegal = false;
      label = 'NB';
      break;
    case 'B':
      extras = { type: 'bye', runs: 1 };
      isLegal = true;
      label = '1B';
      break;
    case 'LB':
      extras = { type: 'legbye', runs: 1 };
      isLegal = true;
      label = '1LB';
      break;
    case 'W':
      if (innState.isFreeHit) {
        wicketType = 'run out';
      } else {
        wicketType = WICKET_TYPES[Math.floor(Math.random() * WICKET_TYPES.length)];
      }
      isWicket = true;
      dismissedBatter = innState.striker;
      label = 'W';
      break;
    default:
      runs = 1;
      label = '1';
  }

  const totalRuns = runs + extras.runs;
  const legalBallIndex = isLegal ? ballInOverBefore + 1 : ballInOverBefore;
  const ballNumber = isLegal
    ? `${over - 1}.${legalBallIndex}`
    : `${over - 1}.${ballInOverBefore} ${label}`;

  const ball = {
    matchId: match.id,
    seq,
    cycle,
    innings,
    over,
    ballInOver: legalBallIndex,
    ballNumber,
    battingTeam: innState.battingTeam,
    bowlingTeam: innState.bowlingTeam,
    batter: innState.striker,
    nonStriker: innState.nonStriker,
    bowler: innState.currentBowler,
    runs,
    extras,
    totalRuns,
    isLegal,
    isBoundary: runs === 4 || runs === 6,
    isFour: runs === 4,
    isSix: runs === 6,
    isWicket,
    wicketType,
    dismissedBatter,
    isFreeHit: innState.isFreeHit,
    label,
    commentary: null,
    commentarySource: null,
    scorecard: null,
    timestamp: new Date().toISOString(),
  };

  // Compute snapshot scorecard immediately after this delivery
  const updatedBalls = [...currentBalls, ball];
  const afterScorecard = computeScorecard({ ...match, cycle }, updatedBalls);
  const afterInn = afterScorecard.inningsData.find((i) => i.innings === innings);

  // Compact snapshot embedded directly on the WS ball payload for sub-second zero-fetch UI updates
  ball.scorecard = {
    cycle,
    innings: afterScorecard.innings,
    battingTeam: afterScorecard.battingTeam,
    battingShort: afterScorecard.battingShort,
    bowlingTeam: afterScorecard.bowlingTeam,
    bowlingShort: afterScorecard.bowlingShort,
    runs: afterScorecard.runs,
    wickets: afterScorecard.wickets,
    overs: afterScorecard.overs,
    legalBalls: afterScorecard.legalBalls,
    runRate: afterScorecard.runRate,
    target: afterScorecard.target,
    runsNeeded: afterScorecard.runsNeeded,
    ballsRemaining: afterScorecard.ballsRemaining,
    requiredRunRate: afterScorecard.requiredRunRate,
    striker: afterScorecard.striker,
    nonStriker: afterScorecard.nonStriker,
    currentBowler: afterScorecard.currentBowler,
    isFreeHit: afterScorecard.isFreeHit,
    partnership: afterScorecard.partnership,
    recentBalls: afterScorecard.recentBalls,
    resultText: afterScorecard.resultText,
    isMatchComplete: afterScorecard.isMatchComplete,
    nextPredictionOver: afterScorecard.nextPredictionOver,
  };

  const overLegalNow = afterInn
    ? afterInn.overSummaries.find((o) => o.over === over)?.legalBalls || 0
    : 0;
  const overJustCompleted = isLegal && overLegalNow === 6;
  const inningsJustEnded = Boolean(afterInn && afterInn.isComplete);

  return {
    ball,
    nextCycle: cycle,
    restartedCycle,
    afterScorecard,
    afterInn,
    overCompleted: overJustCompleted || inningsJustEnded,
    completedOver: overJustCompleted || inningsJustEnded ? { innings, over, cycle } : null,
    inningsEnded: inningsJustEnded,
    completedInnings: inningsJustEnded ? { innings, cycle, detail: afterInn } : null,
    matchCompleted: afterScorecard.isMatchComplete,
  };
};
