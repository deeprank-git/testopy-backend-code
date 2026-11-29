// models/ScriptRun.js
//
// One run of an admin-panel script (utils/scriptCatalog.js), with its output.

import mongoose from "mongoose";

export const SCRIPT_RUN_STATUSES = ["running", "succeeded", "failed", "stopped"];

const scriptRunSchema = new mongoose.Schema(
  {
    script: { type: String, required: true }, // scriptCatalog key
    options: { type: mongoose.Schema.Types.Mixed, default: {} },
    files: { type: [String], default: [] }, // uploaded file names, for the record
    status: { type: String, enum: SCRIPT_RUN_STATUSES, default: "running" },
    startedAt: { type: Date, default: Date.now },
    finishedAt: { type: Date, default: null },
    exitCode: { type: Number, default: null },
    // Combined stdout + stderr. Only the last LOG_MAX characters are kept.
    log: { type: String, default: "" },
    logTruncated: { type: Boolean, default: false },
    startedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
  },
  { timestamps: true }
);

scriptRunSchema.index({ script: 1, startedAt: -1 });
// At most one running run per script.
scriptRunSchema.index({ script: 1 }, { unique: true, partialFilterExpression: { status: "running" } });

export default mongoose.model("ScriptRun", scriptRunSchema);
