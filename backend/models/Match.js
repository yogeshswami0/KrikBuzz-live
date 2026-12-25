import mongoose from 'mongoose';

const InningsSummarySchema = new mongoose.Schema({
  cycle: { type: Number, required: true },
  innings: { type: Number, required: true },
  battingTeam: { type: String, required: true },
  bowlingTeam: { type: String, required: true },
  totalRuns: { type: Number, required: true },
  wickets: { type: Number, required: true },
  overs: { type: String, required: true },
  runRate: { type: Number, required: true },
  highlights: [{ type: String }],
  source: { type: String, default: 'deterministic' },
  generatedAt: { type: Date, default: Date.now },
}, { _id: false });

const MatchSchema = new mongoose.Schema({
  id: {
    type: String,
    required: true,
    unique: true,
    index: true,
    trim: true,
  },
  title: { type: String, required: true },
  subtitle: { type: String, default: '' },
  venue: { type: String, default: 'M. Chinnaswamy Stadium, Bengaluru' },
  format: { type: String, default: 'T5 Express' },
  totalOvers: { type: Number, default: 5 },
  status: {
    type: String,
    enum: ['live', 'upcoming', 'completed'],
    default: 'live',
  },
  teamA: {
    name: { type: String, required: true },
    shortName: { type: String, required: true },
    color: { type: String, default: '#2563eb' },
    players: [{ type: String }],
  },
  teamB: {
    name: { type: String, required: true },
    shortName: { type: String, required: true },
    color: { type: String, default: '#ef4444' },
    players: [{ type: String }],
  },
  tossWinner: { type: String, default: '' },
  tossDecision: { type: String, default: 'bat' },
  cycle: { type: Number, default: 1 },
  currentInnings: { type: Number, default: 1 },
  lastSeq: { type: Number, default: 0 },
  isPaused: { type: Boolean, default: false },
  loopForever: { type: Boolean, default: false },
  inningsSummaries: [InningsSummarySchema],
}, {
  timestamps: true,
});

export default mongoose.model('Match', MatchSchema);
