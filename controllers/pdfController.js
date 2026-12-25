// controllers/pdfController.js
//
// Study-material PDFs. Public endpoints only ever see published (isActive)
// PDFs and never get file.filePath; admin endpoints manage uploads.

import fs from "fs";
import path from "path";
import mongoose from "mongoose";
import { PDFDocument } from "pdf-lib";
import Pdf, { PDF_CONTENT_TYPES, PDF_LANGUAGES } from "../models/Pdf.js";
import Category from "../models/Category.js";
import { toUploadUrl, uploadPathFromUrl, UPLOAD_DIR } from "../middleware/upload.js";
import { slugifyUnicode } from "../utils/slugifyUnicode.js";
import { escapeRegex } from "../utils/escapeRegex.js";

const PUBLIC_SELECT = "-file.filePath -uploadedBy";
const SORTS = {
  latest: { createdAt: -1 },
  downloads: { downloads: -1, createdAt: -1 },
  views: { views: -1, createdAt: -1 },
};

const removeFile = async (urlOrRel) => {
  const abs = uploadPathFromUrl(urlOrRel);
  if (abs) await fs.promises.unlink(abs).catch(() => {});
};

// Delete everything multer stored for this request (used on any rejection).
const cleanupRequestFiles = async (req) => {
  const files = Object.values(req.files ?? {}).flat();
  await Promise.all(files.map((f) => fs.promises.unlink(f.path).catch(() => {})));
};

const countPages = async (absPath) => {
  try {
    const doc = await PDFDocument.load(await fs.promises.readFile(absPath), { ignoreEncryption: true });
    return doc.getPageCount();
  } catch {
    return null;
  }
};

const uniqueSlug = async (source, excludeId) => {
  const base = slugifyUnicode(source) || `pdf-${Date.now()}`;
  let slug = base;
  for (let n = 2; await Pdf.exists({ slug, ...(excludeId ? { _id: { $ne: excludeId } } : {}) }); n++) {
    slug = `${base}-${n}`;
  }
  return slug;
};

const toPositiveInt = (v, fallback) => Math.max(1, parseInt(v, 10) || fallback);

// Shared query -> Mongo filter. `admin` lets drafts through (and supports
// ?status; archived PDFs only show with status=archived). `facetsOnly` stops after the search term, so facet counts don't
// shrink as the visitor narrows the other filters.
export const buildPdfFilter = (query, { admin = false, facetsOnly = false } = {}) => {
  const filter = {};
  if (!admin) filter.isActive = true;
  else {
    filter.isArchived = query.status === "archived" ? true : { $ne: true };
    if (query.status === "published") filter.isActive = true;
    else if (query.status === "draft") filter.isActive = false;
  }

  if (query.q && String(query.q).trim()) {
    const rx = new RegExp(escapeRegex(String(query.q).trim()), "i");
    filter.$or = [{ title: rx }, { description: rx }, { subCategory: rx }, { tags: rx }];
  }
  if (facetsOnly) return filter;

  if (query.category && mongoose.isValidObjectId(query.category)) {
    filter.category = new mongoose.Types.ObjectId(String(query.category));
  }
  if (query.subCategory) filter.subCategory = String(query.subCategory);
  if (PDF_CONTENT_TYPES.includes(query.contentType)) filter.contentType = query.contentType;
  if (PDF_LANGUAGES.includes(query.language)) filter.language = query.language;
  if (query.year && Number.isFinite(Number(query.year))) filter.year = Number(query.year);
  if (query.featured === "true") filter.isFeatured = true;
  return filter;
};

const countBy = (field) => [{ $group: { _id: `$${field}`, count: { $sum: 1 } } }, { $sort: { count: -1, _id: 1 } }];

const buildFacets = async (baseFilter) => {
  const [raw] = await Pdf.aggregate([
    { $match: baseFilter },
    {
      $facet: {
        category: countBy("category"),
        subCategory: [{ $match: { subCategory: { $nin: ["", null] } } }, ...countBy("subCategory")],
        contentType: countBy("contentType"),
        language: countBy("language"),
        year: [
          { $match: { year: { $ne: null } } },
          { $group: { _id: "$year", count: { $sum: 1 } } },
          { $sort: { _id: -1 } },
        ],
      },
    },
  ]);
  const cats = await Category.find({ _id: { $in: raw.category.map((c) => c._id) } }).select("name").lean();
  const catName = Object.fromEntries(cats.map((c) => [String(c._id), c.name]));
  const simple = (rows) => rows.map((r) => ({ value: String(r._id), label: String(r._id), count: r.count }));
  return {
    category: raw.category
      .filter((r) => catName[String(r._id)])
      .map((r) => ({ value: String(r._id), label: catName[String(r._id)], count: r.count })),
    subCategory: simple(raw.subCategory),
    contentType: simple(raw.contentType),
    language: simple(raw.language),
    year: simple(raw.year),
  };
};

const paginate = async (filter, query, select) => {
  const limit = Math.min(toPositiveInt(query.limit, 12), 100);
  const page = toPositiveInt(query.page, 1);
  const sort = SORTS[query.sort] ?? SORTS.latest;
  const [items, total] = await Promise.all([
    Pdf.find(filter)
      .sort(sort)
      .skip((page - 1) * limit)
      .limit(limit)
      .select(select)
      .populate("category", "name slug")
      .lean(),
    Pdf.countDocuments(filter),
  ]);
  return { data: items, total, page, pages: Math.max(1, Math.ceil(total / limit)) };
};

const serverError = (res, message, error) =>
  res.status(500).json({ success: false, message, error: error.message });

// Multipart bodies arrive as strings — coerce back.
const parseBody = (body) => {
  const out = {};
  for (const k of ["title", "description", "subCategory", "contentType", "language", "category"]) {
    if (body[k] !== undefined) out[k] = String(body[k]).trim();
  }
  if (out.category === "") out.category = null;
  if (body.year !== undefined) out.year = body.year === "" ? null : Number(body.year);
  if (body.tags !== undefined) {
    try {
      out.tags = JSON.parse(body.tags);
    } catch {
      out.tags = String(body.tags).split(",").map((t) => t.trim()).filter(Boolean);
    }
  }
  for (const k of ["isFeatured", "isActive", "isArchived"]) {
    if (body[k] !== undefined) out[k] = body[k] === "true" || body[k] === true;
  }
  return out;
};

const validationMessage = (error) =>
  error instanceof mongoose.Error.ValidationError || error instanceof mongoose.Error.CastError
    ? error.message
    : null;

const fileInfo = async (f) => ({
  url: toUploadUrl(f),
  filePath: path.relative(UPLOAD_DIR, f.path).split(path.sep).join("/"),
  size: f.size,
  pages: await countPages(f.path),
  originalName: f.originalname,
});

const IMAGE_EXTENSIONS = [".jpg", ".jpeg", ".png", ".webp", ".gif"];

const startsWithPdfMagic = async (absPath) => {
  const fh = await fs.promises.open(absPath, "r");
  try {
    const { buffer, bytesRead } = await fh.read(Buffer.alloc(5), 0, 5, 0);
    return bytesRead === 5 && buffer.toString("latin1") === "%PDF-";
  } finally {
    await fh.close();
  }
};

// Returns an error message, or null if the uploaded files are acceptable.
// The browser-declared mimetype isn't trusted on its own: files are served
// from /uploads by extension, so the extension (and, for PDFs, the content)
// must match too — otherwise e.g. an .html file could be stored and served.
const checkUploadTypes = async (req) => {
  const pdf = req.files?.pdfFile?.[0];
  const thumb = req.files?.pdfThumbnail?.[0];
  if (pdf) {
    const ext = path.extname(pdf.originalname).toLowerCase();
    if (pdf.mimetype !== "application/pdf" || ext !== ".pdf") return "Only PDF files are allowed for the PDF file";
    if (!(await startsWithPdfMagic(pdf.path))) return "The uploaded file is not a valid PDF";
  }
  if (thumb) {
    const ext = path.extname(thumb.originalname).toLowerCase();
    if (!thumb.mimetype.startsWith("image/") || !IMAGE_EXTENSIONS.includes(ext)) {
      return "Thumbnail must be a JPG, PNG, WebP or GIF image";
    }
  }
  return null;
};

const rejectUpload = async (req, res, status, message) => {
  await cleanupRequestFiles(req);
  return res.status(status).json({ success: false, message });
};

// ─── Admin ────────────────────────────────────────────────────────────────

export const adminListPdfs = async (req, res) => {
  try {
    const result = await paginate(buildPdfFilter(req.query, { admin: true }), req.query, "-file.filePath");
    res.status(200).json({ success: true, ...result });
  } catch (error) {
    serverError(res, "Error fetching PDFs", error);
  }
};

export const adminListSubCategories = async (req, res) => {
  try {
    const values = (await Pdf.distinct("subCategory")).filter(Boolean).sort((a, b) => a.localeCompare(b));
    res.status(200).json({ success: true, data: values });
  } catch (error) {
    serverError(res, "Error fetching sub-categories", error);
  }
};

export const adminCreatePdf = async (req, res) => {
  const typeError = await checkUploadTypes(req);
  if (typeError) return rejectUpload(req, res, 400, typeError);
  const pdf = req.files?.pdfFile?.[0];
  if (!pdf) return rejectUpload(req, res, 400, "PDF file is required");

  try {
    const body = parseBody(req.body);
    const thumb = req.files?.pdfThumbnail?.[0];
    const doc = await Pdf.create({
      ...body,
      slug: await uniqueSlug(req.body.slug || body.title || ""),
      file: await fileInfo(pdf),
      thumbnail: thumb ? toUploadUrl(thumb) : "",
      uploadedBy: req.user?._id,
    });
    res.status(201).json({ success: true, message: "PDF created", data: doc });
  } catch (error) {
    await cleanupRequestFiles(req);
    const msg = validationMessage(error);
    if (msg) return res.status(400).json({ success: false, message: msg });
    serverError(res, "Error creating PDF", error);
  }
};

export const adminUpdatePdf = async (req, res) => {
  const typeError = await checkUploadTypes(req);
  if (typeError) return rejectUpload(req, res, 400, typeError);

  try {
    const doc = await Pdf.findById(req.params.id);
    if (!doc) return rejectUpload(req, res, 404, "PDF not found");

    const body = parseBody(req.body);
    const oldFile = doc.file?.filePath;
    const oldThumb = doc.thumbnail;
    const pdf = req.files?.pdfFile?.[0];
    const thumb = req.files?.pdfThumbnail?.[0];

    Object.assign(doc, body);
    // Archiving unpublishes, and an archived PDF can't be published. Restoring
    // ({ isArchived: false }) therefore leaves a draft.
    if (doc.isArchived) doc.isActive = false;
    if (req.body.slug !== undefined && req.body.slug !== doc.slug) {
      doc.slug = await uniqueSlug(req.body.slug || doc.title, doc._id);
    }
    if (pdf) doc.file = await fileInfo(pdf);
    if (thumb) doc.thumbnail = toUploadUrl(thumb);
    await doc.save();

    if (pdf && oldFile) await removeFile(oldFile);
    if (thumb && oldThumb) await removeFile(oldThumb);
    res.status(200).json({ success: true, message: "PDF updated", data: doc });
  } catch (error) {
    await cleanupRequestFiles(req);
    const msg = validationMessage(error);
    if (msg) return res.status(400).json({ success: false, message: msg });
    serverError(res, "Error updating PDF", error);
  }
};

// Permanent: removes the files too. To archive, PATCH { isArchived: true }.
export const adminDeletePdf = async (req, res) => {
  try {
    const doc = await Pdf.findByIdAndDelete(req.params.id);
    if (!doc) return res.status(404).json({ success: false, message: "PDF not found" });
    await removeFile(doc.file?.filePath);
    await removeFile(doc.thumbnail);
    res.status(200).json({ success: true, message: "PDF deleted" });
  } catch (error) {
    serverError(res, "Error deleting PDF", error);
  }
};

// ─── Public ───────────────────────────────────────────────────────────────

// GET /api/pdfs?q&category&subCategory&contentType&language&year&featured&sort&page&limit
export const listPdfs = async (req, res) => {
  try {
    const [result, facets] = await Promise.all([
      paginate(buildPdfFilter(req.query), req.query, PUBLIC_SELECT),
      buildFacets(buildPdfFilter(req.query, { facetsOnly: true })),
    ]);
    res.status(200).json({ success: true, ...result, facets });
  } catch (error) {
    serverError(res, "Error fetching PDFs", error);
  }
};

// POST /api/pdfs/:slug/view — counts one view. The public site fetches PDFs
// with ?countView=false and calls this once the page is open in the browser,
// so each visit counts once however the page was loaded.
export const countPdfView = async (req, res) => {
  try {
    const { matchedCount } = await Pdf.updateOne(
      { slug: req.params.slug, isActive: true },
      { $inc: { views: 1 } }
    );
    if (!matchedCount) return res.status(404).json({ success: false, message: "PDF not found" });
    res.status(204).end();
  } catch (error) {
    serverError(res, "Error counting view", error);
  }
};

// GET /api/pdfs/:slug — one published PDF (+ up to 4 related), counts a view.
// ?countView=false skips the count; the public site counts the view separately
// (POST /:slug/view above).
export const getPdfBySlug = async (req, res) => {
  try {
    const pdf = await Pdf.findOneAndUpdate(
      { slug: req.params.slug, isActive: true },
      req.query.countView === "false" ? {} : { $inc: { views: 1 } },
      { new: true }
    )
      .select(PUBLIC_SELECT)
      .populate("category", "name slug")
      .lean();
    if (!pdf) return res.status(404).json({ success: false, message: "PDF not found" });

    // No category (e.g. it was deleted) -> no "related" list, rather than
    // letting an undefined filter match arbitrary PDFs.
    const related = pdf.category?._id
      ? await Pdf.find({ category: pdf.category._id, isActive: true, _id: { $ne: pdf._id } })
          .sort({ createdAt: -1 })
          .limit(4)
          .select(PUBLIC_SELECT)
          .populate("category", "name slug")
          .lean()
      : [];
    res.status(200).json({ success: true, data: pdf, related });
  } catch (error) {
    serverError(res, "Error fetching PDF", error);
  }
};

// GET /api/pdfs/:slug/download — sends the file as an attachment, counts it.
export const downloadPdf = async (req, res) => {
  try {
    const pdf = await Pdf.findOne({ slug: req.params.slug, isActive: true }).lean();
    const abs = pdf && uploadPathFromUrl(pdf.file?.filePath);
    if (!abs || !fs.existsSync(abs)) {
      return res.status(404).json({ success: false, message: "File not found" });
    }
    await Pdf.updateOne({ _id: pdf._id }, { $inc: { downloads: 1 } });
    res.download(abs, `${pdf.slug}.pdf`);
  } catch (error) {
    serverError(res, "Error downloading PDF", error);
  }
};
