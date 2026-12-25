import mongoose from 'mongoose';

const PredictionSchema = new mongoose.Schema({
  matchId: { type: String, required: true, index: true },
  cycle: { type: Number, default: 1 },
  userId: { type: String, required: true, index: true },
  userName: { type: String, required: true },
  innings: { type: Number, required: true },
  over: { type: Number, required: true }, // 1-indexed over number
  bucket: {
    type: String,
    enum: ['0-5', '6-10', '11+'],
    required: true,
  },
  scored: { type: Boolean, default: false },
  actualRuns: { type: Number, default: null },
  actualBucket: { type: String, default: null },
  points: { type: Number, default: 0 },
  scoredAt: { type: Date, default: null },
}, {
  timestamps: true,
});

// Database-level guarantee: one prediction per fan per over (per match cycle)
PredictionSchema.index(
  { matchId: 1, cycle: 1, userId: 1, innings: 1, over: 1 },
  { unique: true }
);

export default mongoose.model('Prediction', PredictionSchema);
