import mongoose from 'mongoose';

const BallSchema = new mongoose.Schema({
  matchId: { type: String, required: true, index: true },
  seq: { type: Number, required: true },
  cycle: { type: Number, default: 1, index: true },
  innings: { type: Number, required: true },
  over: { type: Number, required: true }, // 1-indexed over number (1..totalOvers)
  ballInOver: { type: Number, required: true }, // legal ball index within over (0 for extra before legal ball)
  ballNumber: { type: String, required: true }, // e.g. "1.4" or "1.4 WD"
  battingTeam: { type: String, required: true },
  bowlingTeam: { type: String, required: true },
  batter: { type: String, required: true },
  nonStriker: { type: String, required: true },
  bowler: { type: String, required: true },
  runs: { type: Number, default: 0 }, // runs off the bat
  extras: {
    type: { type: String, enum: ['wide', 'noball', 'bye', 'legbye', null], default: null },
    runs: { type: Number, default: 0 },
  },
  totalRuns: { type: Number, required: true }, // runs + extras.runs
  isLegal: { type: Boolean, default: true },
  isBoundary: { type: Boolean, default: false },
  isFour: { type: Boolean, default: false },
  isSix: { type: Boolean, default: false },
  isWicket: { type: Boolean, default: false },
  wicketType: { type: String, default: null },
  dismissedBatter: { type: String, default: null },
  isFreeHit: { type: Boolean, default: false },
  label: { type: String, required: true }, // "0", "1", "4", "6", "W", "WD", "NB", etc.
  commentary: { type: String, default: null },
  commentarySource: { type: String, default: null },
  scorecard: { type: mongoose.Schema.Types.Mixed, default: null },
  timestamp: { type: String, required: true },
}, {
  timestamps: false,
});

// Strict uniqueness & fast replay index for /balls?since=<seq> and WS replay
BallSchema.index({ matchId: 1, seq: 1 }, { unique: true });
BallSchema.index({ matchId: 1, cycle: 1, innings: 1, over: 1 });

export default mongoose.model('Ball', BallSchema);
