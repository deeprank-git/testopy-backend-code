// models/TypingTest.js
//
// An admin-managed typing test: one passage, a language and the keyboard
// layout candidates type it with. See utils/typingScore.js for scoring.

import mongoose from "mongoose";

export const TYPING_LANGUAGES = ["en", "hi", "bn"];
export const TYPING_LAYOUTS = ["qwerty", "remington_gail", "inscript", "own"];
// `own` = the candidate's own OS/phone keyboard (no conversion on our side).
export const LAYOUTS_BY_LANGUAGE = {
  en: ["qwerty"],
  hi: ["remington_gail", "inscript", "own"],
  bn: ["inscript", "own"],
};

const typingTestSchema = new mongoose.Schema(
  {
    title: { type: String, required: true, trim: true },
    slug: { type: String, required: true, unique: true, trim: true },
    description: { type: String, default: "" },
    instructions: { type: String, default: "" },
    category: { type: mongoose.Schema.Types.ObjectId, ref: "Category", default: null, index: true },
    examName: { type: String, default: "", trim: true },
    difficulty: { type: String, enum: ["easy", "medium", "hard"], default: "medium" },
    language: { type: String, enum: TYPING_LANGUAGES, required: true },
    keyboardLayout: {
      type: String,
      enum: TYPING_LAYOUTS,
      required: true,
      validate: {
        // Runs on save() (controllers always load + save, never findByIdAndUpdate),
        // where `this` is the document.
        validator(v) {
          return (LAYOUTS_BY_LANGUAGE[this.language] ?? []).includes(v);
        },
        message: (p) => `Keyboard layout "${p.value}" is not available for this language`,
      },
    },
    passage: { type: String, required: true },
    wordCount: { type: Number, default: 0 },
    durationSeconds: { type: Number, default: 600, min: 30, max: 3600 },
    targetWpm: { type: Number, default: 20, min: 1, max: 200 },
    passAccuracy: { type: Number, default: 90, min: 0, max: 100 },
    allowBackspace: { type: Boolean, default: true },
    thumbnail: { type: String, default: "" },
    isFeatured: { type: Boolean, default: false },
    isActive: { type: Boolean, default: true },
    attemptCount: { type: Number, default: 0 },
  },
  { timestamps: true }
);

typingTestSchema.pre("save", function () {
  if (this.isModified("passage")) {
    this.wordCount = this.passage.trim().split(/\s+/).filter(Boolean).length;
  }
});

typingTestSchema.index({ isActive: 1, isFeatured: -1, createdAt: -1 });

export default mongoose.model("TypingTest", typingTestSchema);
