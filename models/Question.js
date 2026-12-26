// models/Question.js

import mongoose from "mongoose";

// An option has text, an image, or both.
const optionSchema = new mongoose.Schema({
  text: {
    type: String,
    default: "",
  },
  // "" or our own "/uploads/…" path, owned by this question like `image` below.
  image: {
    type: String,
    default: "",
  },
});

const questionSchema = new mongoose.Schema(
  {
    questionText: {
      type: String,
      required: true,
    },

    // Optional picture shown under the text: "" or our own "/uploads/…" path.
    // Each question owns its file (duplicating copies it).
    image: {
      type: String,
      default: "",
    },

    options: {
      type: [optionSchema],
      validate: [
        { validator: (arr) => arr.length === 4 || arr.length === 5, message: "Must have 4 or 5 options" },
        {
          validator: (arr) => arr.every((o) => o.text?.trim() || o.image),
          message: "Every option needs text or an image",
        },
      ],
    },

    correctAnswer: {
      type: Number, // index (0–3)
      required: true,
    },

    explanation: {
      type: String,
      default: "",
    },

    // Optional picture shown with the explanation. Like `explanation`, never
    // sent to students before they submit (testAttemptController.js).
    explanationImage: {
      type: String,
      default: "",
    },

    test: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Test",
      required: true,
    },

    // References a Test.sections[]._id subdocument, not a top-level
    // collection — validated in the controller against the Test's own
    // sections array rather than via a Mongoose `ref`.
    section: {
      type: mongoose.Schema.Types.ObjectId,
      required: true,
    },

    marks: {
      type: Number,
      default: 1,
    },

    order: {
      type: Number,
      default: 0,
    },

    isActive: {
      type: Boolean,
      default: true,
    },
  },
  { timestamps: true }
);

export default mongoose.model("Question", questionSchema);