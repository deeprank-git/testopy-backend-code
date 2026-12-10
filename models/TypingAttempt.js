// models/TypingAttempt.js
//
// One run of a typing test. Created on the candidate's first keystroke
// (startedAt is the server's clock), scored on submit by utils/typingScore.js.
// Guest attempts (user: null) and never-submitted attempts expire after 30
// days; a logged-in user's submitted attempt is kept (expiresAt cleared).

import mongoose from "mongoose";

const THIRTY_DAYS_MS = 30 * 24 * 3600 * 1000;

const typingAttemptSchema = new mongoose.Schema(
  {
    test: { type: mongoose.Schema.Types.ObjectId, ref: "TypingTest", required: true, index: true },
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null, index: true },
    status: { type: String, enum: ["started", "submitted"], default: "started" },
    startedAt: { type: Date, required: true },
    submittedAt: { type: Date, default: null },
    typedText: { type: String, default: "" },
    elapsedSeconds: { type: Number, default: 0 },
    grossWpm: { type: Number, default: 0 },
    netWpm: { type: Number, default: 0 },
    cpm: { type: Number, default: 0 },
    accuracy: { type: Number, default: 0 },
    typedWords: { type: Number, default: 0 },
    correctWords: { type: Number, default: 0 },
    majorMistakes: { type: Number, default: 0 },
    minorMistakes: { type: Number, default: 0 },
    passed: { type: Boolean, default: false },
    // Typed long enough (or finished the passage) to count for pass/leaderboard.
    qualified: { type: Boolean, default: false },
    review: {
      type: [{ _id: false, expected: String, typed: String, status: String }],
      default: [],
    },
    expiresAt: { type: Date, default: () => new Date(Date.now() + THIRTY_DAYS_MS) },
  },
  { timestamps: true }
);

typingAttemptSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
typingAttemptSchema.index({ test: 1, status: 1, netWpm: -1 });
typingAttemptSchema.index({ user: 1, status: 1, submittedAt: -1 });

export default mongoose.model("TypingAttempt", typingAttemptSchema);
