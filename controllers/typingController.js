// controllers/typingController.js
//
// Typing tests: public browsing, attempts (guests and users), history,
// leaderboard, and admin management. Results are always computed here from
// the typed text and the server's own start time — never taken from the client.

import fs from "fs";
import path from "path";
import mongoose from "mongoose";
import TypingTest, { TYPING_LANGUAGES } from "../models/TypingTest.js";
import TypingAttempt from "../models/TypingAttempt.js";
import { scoreTyping } from "../utils/typingScore.js";
import { escapeRegex } from "../utils/escapeRegex.js";
import { slugifyUnicode } from "../utils/slugifyUnicode.js";
import { toUploadUrl, uploadPathFromUrl } from "../middleware/upload.js";

const GRACE_SECONDS = 5;
// An attempt only counts (pass/fail, leaderboard) when it looks like a real
// sitting: typed for at least a minute (or the whole test if shorter),
// submitted soon after time ran out, and at a humanly possible speed.
// Without keystroke logging this can't stop a determined cheat, but it stops
// the cheap ones (pasting via the API, blocking the auto-submit).
const MIN_QUALIFYING_SECONDS = 60;
const LATE_SUBMIT_SECONDS = 60;
const MAX_PLAUSIBLE_WPM = 200;

const serverError = (res, message, error) =>
  res.status(500).json({ success: false, message, error: error.message });
const notFound = (res, what = "Typing test") =>
  res.status(404).json({ success: false, message: `${what} not found` });
const findActiveBySlug = (slug) => TypingTest.findOne({ slug, isActive: true });
const sameUser = (a, b) => !!a && !!b && String(a) === String(b);
const pageParams = (query, defaultLimit) => ({
  limit: Math.min(Math.max(parseInt(query.limit, 10) || defaultLimit, 1), 100),
  page: Math.max(parseInt(query.page, 10) || 1, 1),
});

const buildTestFilter = (query, { admin = false } = {}) => {
  const filter = {};
  if (!admin) filter.isActive = true;
  else if (query.status === "published") filter.isActive = true;
  else if (query.status === "draft") filter.isActive = false;
  if (TYPING_LANGUAGES.includes(query.language)) filter.language = query.language;
  if (query.category && mongoose.isValidObjectId(query.category)) filter.category = query.category;
  if (query.q && String(query.q).trim()) {
    const rx = new RegExp(escapeRegex(String(query.q).trim()), "i");
    filter.$or = [{ title: rx }, { examName: rx }, { description: rx }];
  }
  return filter;
};

const listTests = async (filter, query, defaultLimit) => {
  const { limit, page } = pageParams(query, defaultLimit);
  const [items, total] = await Promise.all([
    TypingTest.find(filter)
      .sort({ isFeatured: -1, createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .select("-passage -instructions")
      .populate("category", "name")
      .lean(),
    TypingTest.countDocuments(filter),
  ]);
  return { data: items, total, page, pages: Math.max(1, Math.ceil(total / limit)) };
};

// ─── Public ───────────────────────────────────────────────────────────────

// GET /api/typing-tests?language&category&q&page&limit
export const listTypingTests = async (req, res) => {
  try {
    res.status(200).json({ success: true, ...(await listTests(buildTestFilter(req.query), req.query, 24)) });
  } catch (error) {
    serverError(res, "Error fetching typing tests", error);
  }
};

// GET /api/typing-tests/:slug
export const getTypingTest = async (req, res) => {
  try {
    const test = await findActiveBySlug(req.params.slug).populate("category", "name").lean();
    if (!test) return notFound(res);
    res.status(200).json({ success: true, data: test });
  } catch (error) {
    serverError(res, "Error fetching typing test", error);
  }
};

// GET /api/typing-tests/:slug/leaderboard — best qualifying attempt per
// logged-in user (accuracy >= the test's pass accuracy), top 20.
export const getLeaderboard = async (req, res) => {
  try {
    const test = await findActiveBySlug(req.params.slug).lean();
    if (!test) return notFound(res);
    const rows = await TypingAttempt.aggregate([
      {
        $match: {
          test: test._id,
          status: "submitted",
          user: { $ne: null },
          qualified: true,
          accuracy: { $gte: test.passAccuracy },
        },
      },
      { $sort: { netWpm: -1, accuracy: -1, submittedAt: 1 } },
      {
        $group: {
          _id: "$user",
          netWpm: { $first: "$netWpm" },
          accuracy: { $first: "$accuracy" },
          submittedAt: { $first: "$submittedAt" },
        },
      },
      { $sort: { netWpm: -1, accuracy: -1, submittedAt: 1 } },
      { $limit: 20 },
      { $lookup: { from: "users", localField: "_id", foreignField: "_id", as: "u" } },
      {
        $project: {
          _id: 0,
          userId: "$_id",
          netWpm: 1,
          accuracy: 1,
          submittedAt: 1,
          name: { $ifNull: [{ $first: "$u.name" }, "Student"] },
          profilePicture: { $first: "$u.profilePicture" },
        },
      },
    ]);
    res.status(200).json({ success: true, data: rows.map((r, i) => ({ rank: i + 1, ...r })) });
  } catch (error) {
    serverError(res, "Error fetching leaderboard", error);
  }
};

// ─── Attempts ─────────────────────────────────────────────────────────────

// POST /api/typing-tests/:slug/start — sent on the first keystroke.
export const startAttempt = async (req, res) => {
  try {
    const test = await findActiveBySlug(req.params.slug).lean();
    if (!test) return notFound(res);
    const attempt = await TypingAttempt.create({
      test: test._id,
      user: req.user?._id ?? null,
      startedAt: new Date(),
    });
    res.status(201).json({ success: true, data: { attemptId: attempt._id, startedAt: attempt.startedAt } });
  } catch (error) {
    serverError(res, "Error starting attempt", error);
  }
};

// Loads :id and checks access: a user's attempt is only theirs; a guest
// attempt is open to whoever holds its id. Sends the error response itself
// and returns null when access fails.
const loadAttemptFor = async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    notFound(res, "Attempt");
    return null;
  }
  const attempt = await TypingAttempt.findById(req.params.id);
  if (!attempt) {
    notFound(res, "Attempt");
    return null;
  }
  if (attempt.user && !sameUser(attempt.user, req.user?._id)) {
    res.status(403).json({ success: false, message: "Not your attempt" });
    return null;
  }
  return attempt;
};

// POST /api/typing-attempts/:id/submit { typedText }
export const submitAttempt = async (req, res) => {
  try {
    const attempt = await loadAttemptFor(req, res);
    if (!attempt) return;
    if (attempt.status === "submitted") {
      return res.status(409).json({ success: false, message: "Attempt already submitted" });
    }
    const test = await TypingTest.findById(attempt.test).lean();
    if (!test) return notFound(res);

    const typedText = String(req.body?.typedText ?? "").slice(0, test.passage.length * 3);
    const realElapsed = Math.max((Date.now() - attempt.startedAt.getTime()) / 1000, 1);
    const elapsed = Math.min(realElapsed, test.durationSeconds + GRACE_SECONDS);
    const result = scoreTyping({
      passage: test.passage,
      typed: typedText,
      elapsedSeconds: elapsed,
      targetWpm: test.targetWpm,
      passAccuracy: test.passAccuracy,
    });
    const qualified =
      realElapsed >= Math.min(MIN_QUALIFYING_SECONDS, test.durationSeconds) &&
      realElapsed <= test.durationSeconds + LATE_SUBMIT_SECONDS &&
      result.grossWpm <= MAX_PLAUSIBLE_WPM;
    Object.assign(attempt, result, {
      qualified,
      passed: result.passed && qualified,
      typedText,
      elapsedSeconds: Math.round(elapsed),
      status: "submitted",
      submittedAt: new Date(),
    });
    // null (not undefined): the TTL index ignores it, and Mongoose won't
    // re-apply the 30-day default when the document is loaded again.
    if (attempt.user) attempt.expiresAt = null;
    await attempt.save();
    await TypingTest.updateOne({ _id: test._id }, { $inc: { attemptCount: 1 } });
    res.status(200).json({ success: true, data: attempt });
  } catch (error) {
    serverError(res, "Error submitting attempt", error);
  }
};

// GET /api/typing-attempts/:id
export const getAttempt = async (req, res) => {
  try {
    const attempt = await loadAttemptFor(req, res);
    if (!attempt) return;
    await attempt.populate(
      "test",
      "title slug passage language keyboardLayout targetWpm passAccuracy durationSeconds"
    );
    res.status(200).json({ success: true, data: attempt });
  } catch (error) {
    serverError(res, "Error fetching attempt", error);
  }
};

// GET /api/typing-attempts/me — own submitted attempts + best per test.
export const myAttempts = async (req, res) => {
  try {
    const mine = { user: req.user._id, status: "submitted" };
    const [items, bests] = await Promise.all([
      TypingAttempt.find(mine)
        .sort({ submittedAt: -1 })
        .limit(100)
        .select("-review -typedText")
        .populate("test", "title slug language keyboardLayout")
        .lean(),
      TypingAttempt.aggregate([
        { $match: mine },
        { $sort: { netWpm: -1 } },
        {
          $group: {
            _id: "$test",
            netWpm: { $first: "$netWpm" },
            accuracy: { $first: "$accuracy" },
            attempts: { $sum: 1 },
          },
        },
        { $lookup: { from: "typingtests", localField: "_id", foreignField: "_id", as: "t" } },
        {
          $project: {
            _id: 0,
            netWpm: 1,
            accuracy: 1,
            attempts: 1,
            test: {
              _id: "$_id",
              title: { $first: "$t.title" },
              slug: { $first: "$t.slug" },
              language: { $first: "$t.language" },
            },
          },
        },
        { $sort: { netWpm: -1 } },
      ]),
    ]);
    res.status(200).json({ success: true, data: items, bests });
  } catch (error) {
    serverError(res, "Error fetching typing history", error);
  }
};

// ─── Admin ────────────────────────────────────────────────────────────────

const IMAGE_EXTENSIONS = [".jpg", ".jpeg", ".png", ".webp", ".gif"];
const STRING_FIELDS = ["title", "description", "instructions", "examName", "difficulty", "language", "keyboardLayout", "passage"];
const NUMBER_FIELDS = ["durationSeconds", "targetWpm", "passAccuracy"];
const BOOL_FIELDS = ["allowBackspace", "isFeatured", "isActive"];

const removeFile = async (url) => {
  const abs = uploadPathFromUrl(url);
  if (abs) await fs.promises.unlink(abs).catch(() => {});
};
const discardUpload = async (req) => {
  if (req.file) await fs.promises.unlink(req.file.path).catch(() => {});
};
const isBadThumbnail = (f) =>
  !!f && (!f.mimetype.startsWith("image/") || !IMAGE_EXTENSIONS.includes(path.extname(f.originalname).toLowerCase()));
const isValidationError = (e) =>
  e instanceof mongoose.Error.ValidationError || e instanceof mongoose.Error.CastError;

const uniqueSlug = async (source, excludeId) => {
  const base = slugifyUnicode(source) || `typing-${Date.now()}`;
  let slug = base;
  for (let n = 2; await TypingTest.exists({ slug, ...(excludeId ? { _id: { $ne: excludeId } } : {}) }); n++) {
    slug = `${base}-${n}`;
  }
  return slug;
};

// Multipart bodies arrive as strings — coerce back.
const parseTypingBody = (body) => {
  const out = {};
  for (const k of STRING_FIELDS) if (body[k] !== undefined) out[k] = String(body[k]).trim();
  for (const k of NUMBER_FIELDS) if (body[k] !== undefined && body[k] !== "") out[k] = Number(body[k]);
  for (const k of BOOL_FIELDS) if (body[k] !== undefined) out[k] = body[k] === true || body[k] === "true";
  if (body.category !== undefined) {
    out.category = body.category && mongoose.isValidObjectId(body.category) ? body.category : null;
  }
  return out;
};

const rejectThumbnail = async (req, res) => {
  await discardUpload(req);
  res.status(400).json({ success: false, message: "Thumbnail must be a JPG, PNG, WebP or GIF image" });
};

// GET /api/admin/typing-tests?q&language&status&page&limit
export const adminListTypingTests = async (req, res) => {
  try {
    res.status(200).json({ success: true, ...(await listTests(buildTestFilter(req.query, { admin: true }), req.query, 20)) });
  } catch (error) {
    serverError(res, "Error fetching typing tests", error);
  }
};

// GET /api/admin/typing-tests/:id — full test (with passage) for editing.
export const adminGetTypingTest = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return notFound(res);
    const test = await TypingTest.findById(req.params.id).lean();
    if (!test) return notFound(res);
    res.status(200).json({ success: true, data: test });
  } catch (error) {
    serverError(res, "Error fetching typing test", error);
  }
};

export const adminCreateTypingTest = async (req, res) => {
  if (isBadThumbnail(req.file)) return rejectThumbnail(req, res);
  try {
    const body = parseTypingBody(req.body);
    const test = new TypingTest({
      ...body,
      slug: await uniqueSlug(req.body.slug || body.title || ""),
      thumbnail: req.file ? toUploadUrl(req.file) : "",
    });
    await test.save();
    res.status(201).json({ success: true, message: "Typing test created", data: test });
  } catch (error) {
    await discardUpload(req);
    if (isValidationError(error)) return res.status(400).json({ success: false, message: error.message });
    serverError(res, "Error creating typing test", error);
  }
};

export const adminUpdateTypingTest = async (req, res) => {
  if (isBadThumbnail(req.file)) return rejectThumbnail(req, res);
  try {
    const test = mongoose.isValidObjectId(req.params.id) ? await TypingTest.findById(req.params.id) : null;
    if (!test) {
      await discardUpload(req);
      return notFound(res);
    }
    const oldThumb = test.thumbnail;
    Object.assign(test, parseTypingBody(req.body));
    if (req.body.slug !== undefined && req.body.slug !== test.slug) {
      test.slug = await uniqueSlug(req.body.slug || test.title, test._id);
    }
    if (req.file) test.thumbnail = toUploadUrl(req.file);
    await test.save();
    if (req.file && oldThumb) await removeFile(oldThumb);
    res.status(200).json({ success: true, message: "Typing test updated", data: test });
  } catch (error) {
    await discardUpload(req);
    if (isValidationError(error)) return res.status(400).json({ success: false, message: error.message });
    serverError(res, "Error updating typing test", error);
  }
};

export const adminDeleteTypingTest = async (req, res) => {
  try {
    const test = mongoose.isValidObjectId(req.params.id) ? await TypingTest.findByIdAndDelete(req.params.id) : null;
    if (!test) return notFound(res);
    await TypingAttempt.deleteMany({ test: test._id });
    await removeFile(test.thumbnail);
    res.status(200).json({ success: true, message: "Typing test deleted" });
  } catch (error) {
    serverError(res, "Error deleting typing test", error);
  }
};
