// models/SiteContent.js
//
// Admin CMS: one document per content section (e.g. "home.hero", "footer").
// `data` holds only the fields an admin changed; everything else falls back to
// the built-in default on the frontend (src/lib/cms/) or, for emails, in
// config/emailContent.js.
import mongoose from "mongoose";

const siteContentSchema = new mongoose.Schema(
  {
    key: { type: String, required: true, unique: true, trim: true },
    data: { type: mongoose.Schema.Types.Mixed, default: {} },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true, minimize: false }
);

export default mongoose.model("SiteContent", siteContentSchema);
