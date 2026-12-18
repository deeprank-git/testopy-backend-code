// controllers/contentController.js
//
// Admin CMS sections (models/SiteContent.js). Public reads go through the
// cached store (utils/siteContentStore.js), cleared on every write.
import SiteContent from "../models/SiteContent.js";
import SiteContentRevision, { REVISIONS_KEPT } from "../models/SiteContentRevision.js";
import { cleanContentData, isValidContentKey } from "../utils/contentData.js";
import { clearContentCache, getContentData } from "../utils/siteContentStore.js";

const MAX_KEYS_PER_READ = 50;

const fail = (res, error, message) =>
  res.status(500).json({ success: false, message, error: error.message });

// GET /api/content?keys=a,b
export const getContent = async (req, res) => {
  try {
    const keys = String(req.query.keys ?? "").split(",").map((k) => k.trim()).filter(Boolean);
    if (keys.length > MAX_KEYS_PER_READ) {
      return res.status(400).json({ success: false, message: `At most ${MAX_KEYS_PER_READ} keys` });
    }
    const valid = [...new Set(keys.filter(isValidContentKey))];
    const entries = await Promise.all(valid.map(async (k) => [k, await getContentData(k)]));
    res.status(200).json({ success: true, data: Object.fromEntries(entries) });
  } catch (error) {
    fail(res, error, "Error fetching content");
  }
};

// GET /api/admin/content
export const listContent = async (req, res) => {
  try {
    const docs = await SiteContent.find().populate("updatedBy", "name email").sort({ key: 1 }).lean();
    res.status(200).json({ success: true, data: docs });
  } catch (error) {
    fail(res, error, "Error fetching content");
  }
};

const addRevision = async (key, data, userId) => {
  await SiteContentRevision.create({ key, data, savedBy: userId });
  const old = await SiteContentRevision.find({ key }).sort({ createdAt: -1, _id: -1 }).skip(REVISIONS_KEPT).select("_id");
  if (old.length) await SiteContentRevision.deleteMany({ _id: { $in: old.map((r) => r._id) } });
};

const conflict = (res, existing) =>
  res.status(409).json({
    success: false,
    message: "This section was changed by someone else since you opened it.",
    data: existing,
  });

// PUT /api/admin/content/:key  body: { data, expectedUpdatedAt?, force? }
// expectedUpdatedAt: the updatedAt the editor opened (ISO string), or null when
// the section had never been saved. Omit it to skip the check.
export const saveContent = async (req, res) => {
  try {
    const { key } = req.params;
    if (!isValidContentKey(key)) return res.status(400).json({ success: false, message: "Invalid section key" });
    const cleaned = cleanContentData(req.body?.data);
    if (!cleaned.ok) return res.status(400).json({ success: false, message: cleaned.message });

    const existing = await SiteContent.findOne({ key });
    const { expectedUpdatedAt: expected, force } = req.body ?? {};
    if (existing && expected !== undefined && !force) {
      // null = "it was unsaved when I opened it", so any existing doc is a conflict.
      if (expected === null || existing.updatedAt.toISOString() !== expected) return conflict(res, existing);
    }

    const doc = existing ?? new SiteContent({ key });
    doc.data = cleaned.data;
    doc.updatedBy = req.user._id;
    doc.markModified("data");
    try {
      await doc.save();
    } catch (error) {
      // Two admins created the same section at the same moment (unique key).
      if (error?.code === 11000) return conflict(res, await SiteContent.findOne({ key }));
      throw error;
    }
    await addRevision(key, cleaned.data, req.user._id);
    clearContentCache();
    res.status(200).json({ success: true, message: "Saved", data: doc });
  } catch (error) {
    fail(res, error, "Error saving content");
  }
};

// DELETE /api/admin/content/:key  (reset whole section to default)
export const resetContent = async (req, res) => {
  try {
    const { key } = req.params;
    if (!isValidContentKey(key)) return res.status(400).json({ success: false, message: "Invalid section key" });
    await SiteContent.deleteOne({ key });
    await addRevision(key, {}, req.user._id);
    clearContentCache();
    res.status(200).json({ success: true, message: "Reset to default" });
  } catch (error) {
    fail(res, error, "Error resetting content");
  }
};

// GET /api/admin/content/:key/revisions
export const listRevisions = async (req, res) => {
  try {
    const revs = await SiteContentRevision.find({ key: req.params.key })
      .sort({ createdAt: -1, _id: -1 })
      .limit(REVISIONS_KEPT)
      .populate("savedBy", "name email")
      .lean();
    res.status(200).json({ success: true, data: revs });
  } catch (error) {
    fail(res, error, "Error fetching revisions");
  }
};
