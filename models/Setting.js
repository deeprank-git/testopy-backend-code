// models/Setting.js
//
// Site-wide settings. This is a singleton — there is only ever meant to
// be one Setting document. getOrCreate() below is how every controller
// should fetch it, so we never end up with two competing "the" settings
// rows.

import mongoose from "mongoose";

const settingSchema = new mongoose.Schema(
  {
    siteName: {
      type: String,
      default: "Testopy",
    },

    logo: {
      type: String,
      default: "",
    },

    contactEmail: {
      type: String,
      default: "",
    },

    socialLinks: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },

    maintenanceMode: {
      type: Boolean,
      default: false,
    },

    // Site-wide <title>, meta description and share image (admin SEO page). Empty means
    // the frontend's built-in text applies.
    seo: {
      metaTitle: { type: String, default: "", trim: true },
      metaDescription: { type: String, default: "", trim: true },
      // Link preview image (og:image): an /uploads/ path or a full URL.
      ogImage: { type: String, default: "", trim: true },
    },
  },
  { timestamps: true }
);

settingSchema.statics.getOrCreate = async function () {
  let setting = await this.findOne();
  if (!setting) {
    setting = await this.create({});
  }
  return setting;
};

export default mongoose.model("Setting", settingSchema);
