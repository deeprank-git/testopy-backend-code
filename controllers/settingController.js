// controllers/settingController.js

import Setting from "../models/Setting.js";
import { clearMaintenanceCache } from "../middleware/maintenance.js";

// ✅ GET /api/settings — public, frontend needs this before login even happens
// (site name, logo, maintenance banner, etc.)
export const getSettings = async (req, res) => {
  try {
    const settings = await Setting.getOrCreate();
    res.status(200).json({ success: true, data: settings });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Error fetching settings",
      error: error.message,
    });
  }
};

const SEO_LIMITS = { metaTitle: 200, metaDescription: 500, ogImage: 1000 };

// The share image must be an uploaded file (/uploads/…) or an http(s) URL, in
// a format every sharing app shows (WhatsApp, Facebook and others skip WebP/SVG).
const SHARE_IMAGE_LINK = /^(\/uploads\/|https?:\/\/)/i;
const SHARE_IMAGE_FORMAT = /\.(png|jpe?g|gif)([?#].*)?$/i;

// Checks req.body.seo; returns an error message, or null when it is valid.
const seoError = (seo) => {
  if (seo === null || typeof seo !== "object" || Array.isArray(seo)) {
    return "seo must be an object";
  }
  for (const [key, max] of Object.entries(SEO_LIMITS)) {
    const value = seo[key];
    if (value === undefined) continue;
    if (typeof value !== "string") return `seo.${key} must be text`;
    if (value.trim().length > max) return `seo.${key} must be at most ${max} characters`;
  }
  const image = typeof seo.ogImage === "string" ? seo.ogImage.trim() : "";
  if (image && !SHARE_IMAGE_LINK.test(image)) {
    return "The share image must be an uploaded file or a link starting with http:// or https://";
  }
  if (image && !SHARE_IMAGE_FORMAT.test(image)) {
    return "The share image must be a PNG, JPG or GIF";
  }
  return null;
};

// ✅ PUT /api/admin/settings — upsert the single settings document
export const updateSettings = async (req, res) => {
  try {
    const { siteName, logo, contactEmail, socialLinks, maintenanceMode, seo } = req.body;

    if (seo !== undefined) {
      const message = seoError(seo);
      if (message) return res.status(400).json({ success: false, message });
    }

    const settings = await Setting.getOrCreate();

    if (seo !== undefined) {
      for (const key of Object.keys(SEO_LIMITS)) {
        if (seo[key] !== undefined) settings.seo[key] = seo[key];
      }
    }

    if (siteName !== undefined) settings.siteName = siteName;
    if (logo !== undefined) settings.logo = logo;
    if (contactEmail !== undefined) settings.contactEmail = contactEmail;
    if (socialLinks !== undefined) settings.socialLinks = socialLinks;
    if (maintenanceMode !== undefined) settings.maintenanceMode = maintenanceMode;

    await settings.save();
    clearMaintenanceCache();

    res.status(200).json({ success: true, message: "Settings updated", data: settings });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Error updating settings",
      error: error.message,
    });
  }
};
