// controllers/pageController.js

import Page from "../models/Page.js";
import { sanitizeRichText } from "../utils/contentData.js";

// The site renders page content as HTML, so string content is sanitized on
// every save (the same rules as CMS rich text). Structured content is kept.
const cleanContent = (content) =>
  typeof content === "string" ? sanitizeRichText(content) : content;

// The content fields to store: cleaned content, and format "html" when it is
// a string (so the site knows it isn't an older, unsanitized record). Only
// the server sets format; a client can't mark old content as new.
const contentFields = (content) => ({
  content: cleanContent(content),
  format: typeof content === "string" ? "html" : undefined,
});

// ✅ GET /api/pages/:slug — public, only published pages
export const getPageBySlug = async (req, res) => {
  try {
    const page = await Page.findOne({ slug: req.params.slug, status: "published" });

    if (!page) {
      return res.status(404).json({ success: false, message: "Page not found" });
    }

    res.status(200).json({ success: true, data: page });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Error fetching page",
      error: error.message,
    });
  }
};

// ✅ GET /api/admin/pages — admin sees drafts too
export const getAllPagesAdmin = async (req, res) => {
  try {
    const filter = {};
    if (req.query.status) filter.status = req.query.status;

    const pages = await Page.find(filter).sort({ updatedAt: -1 });
    res.status(200).json({ success: true, count: pages.length, data: pages });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Error fetching pages",
      error: error.message,
    });
  }
};

// ✅ CREATE (Admin)
export const createPage = async (req, res) => {
  try {
    const { slug, title, content, status } = req.body;

    const exists = await Page.findOne({ slug });
    if (exists) {
      return res.status(400).json({ success: false, message: "A page with this slug already exists" });
    }

    const page = await Page.create({
      slug,
      title,
      ...contentFields(content),
      status,
      updatedBy: req.user.id,
    });

    res.status(201).json({ success: true, message: "Page created", data: page });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Error creating page",
      error: error.message,
    });
  }
};

// The client's own `format` is ignored (see contentFields).
const withoutFormat = (body) => {
  const rest = { ...body };
  delete rest.format;
  return rest;
};

// ✅ UPDATE (Admin)
export const updatePage = async (req, res) => {
  try {
    // Express 5 leaves req.body undefined when the request has no JSON body.
    const body = req.body ?? {};
    const update = { ...withoutFormat(body), updatedBy: req.user.id };
    if ("content" in body) {
      const { content, format } = contentFields(body.content);
      update.content = content;
      // Non-text content isn't sanitized HTML: drop an earlier "html" mark.
      if (format) update.format = format;
      else update.$unset = { format: 1 };
    }
    const updated = await Page.findByIdAndUpdate(req.params.id, update, {
      new: true,
      runValidators: true,
    });

    if (!updated) {
      return res.status(404).json({ success: false, message: "Page not found" });
    }

    res.status(200).json({ success: true, message: "Page updated", data: updated });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Error updating page",
      error: error.message,
    });
  }
};

// ✅ DELETE (Admin) — pages are few and static, so a real delete is fine here
export const deletePage = async (req, res) => {
  try {
    const deleted = await Page.findByIdAndDelete(req.params.id);

    if (!deleted) {
      return res.status(404).json({ success: false, message: "Page not found" });
    }

    res.status(200).json({ success: true, message: "Page deleted" });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Error deleting page",
      error: error.message,
    });
  }
};
