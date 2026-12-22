// models/SiteContentRevision.js
//
// Saved versions of a SiteContent section, newest first, trimmed to
// REVISIONS_KEPT per key by the controller. A reset to default is stored as a
// revision with data {}.
import mongoose from "mongoose";

export const REVISIONS_KEPT = 10;

const revisionSchema = new mongoose.Schema(
  {
    key: { type: String, required: true, index: true },
    data: { type: mongoose.Schema.Types.Mixed, default: {} },
    savedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: { createdAt: true, updatedAt: false }, minimize: false }
);

revisionSchema.index({ key: 1, createdAt: -1 });

export default mongoose.model("SiteContentRevision", revisionSchema);
