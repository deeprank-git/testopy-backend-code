import mongoose from "mongoose";
import { slugify } from "../utils/slugify.js";

const testSeriesSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
    },

    slug: {
      type: String,
      unique: true,
      lowercase: true,
      trim: true,
    },

    description: {
      type: String,
      default: "",
    },

    category: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Category",
      required: true,
    },

    image: {
      type: String,
      default: "",
    },

    officialWebsite: {
      type: String,
      default: "",
    },

    applyLink: {
      type: String,
      default: "",
    },

    notificationPdf: {
      type: String,
      default: "",
    },

    totalTests: {
      type: Number,
      default: 0,
    },

    isActive: {
      type: Boolean,
      default: true,
    },

    isPublished: {
      type: Boolean,
      default: false,
    },

    isPaid: {
      type: Boolean,
      default: false,
    },

    // Admin-picked: shown in the home page's "Popular Exams" row.
    isPopular: {
      type: Boolean,
      default: false,
    },

    // Display sequence within its category (ascending), set by drag-reorder in
    // the admin Exams pages. Ties (e.g. older docs all at 0) fall back to newest first.
    order: {
      type: Number,
      default: 0,
    },

    price: {
      type: Number,
      default: 0,
    },

    importantDates: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },

    // What the Testbook import last wrote into importantDates, per label.
    // An entry that still matches it hasn't been edited by an admin, so a
    // later `--refresh-dates` run may update it. Not part of the API.
    importedDates: {
      type: mongoose.Schema.Types.Mixed,
      select: false,
    },

    // Exam page sections written by admins as plain text ("" = not added).
    // See utils/examDetails.js for the rules.
    examDetails: {
      eligibility: { type: String, default: "" },
      pattern: { type: String, default: "" },
      syllabus: { type: String, default: "" },
    },

    negativeMarking: {
      type: Boolean,
      default: false,
    },

    negativeMarksPerQuestion: {
      type: Number,
      default: 0,
    },

    marksPerQuestion: {
      type: Number,
      default: 1,
    },

    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
    },

    // Testbook target _id, set by scripts/importTestbookExams.js so re-imports
    // can recognise an exam even after it's renamed.
    testbookId: {
      type: String,
      index: true,
      sparse: true,
    },
  },
  { timestamps: true }
);

// Mongoose 9: pre("save") no longer receives a next() callback — the first
// arg is a SaveOptions object. Just mutate `this` synchronously; no callback needed.
testSeriesSchema.pre("save", function () {
  if (this.isModified("name")) {
    this.slug = slugify(this.name);
  }
});

// findByIdAndUpdate/findOneAndUpdate skip pre("save"), so slug would otherwise
// go stale on rename — regenerate it here whenever `name` is part of the update.
testSeriesSchema.pre("findOneAndUpdate", function () {
  const update = this.getUpdate();
  const name = update.name ?? update.$set?.name;
  if (!name) return;
  const slug = slugify(name);
  if (update.$set) update.$set.slug = slug;
  else update.slug = slug;
});

export default mongoose.model("TestSeries", testSeriesSchema);