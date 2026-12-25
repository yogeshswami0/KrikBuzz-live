import mongoose from 'mongoose';

const ChatMessageSchema = new mongoose.Schema({
  matchId: { type: String, required: true, index: true },
  userId: { type: String, required: true },
  userName: { type: String, required: true },
  role: { type: String, enum: ['fan', 'admin'], default: 'fan' },
  text: { type: String, required: true, maxlength: 300 },
  createdAt: { type: Date, default: Date.now, index: true },
});

ChatMessageSchema.index({ matchId: 1, createdAt: -1 });

export default mongoose.model('ChatMessage', ChatMessageSchema);
