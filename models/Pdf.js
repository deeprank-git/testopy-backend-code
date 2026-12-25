// models/Pdf.js
//
// A downloadable study PDF (question paper, mock set, notes…) shown in the
// public /pdfs library. The file lives on local disk under UPLOAD_DIR;
// `file.filePath` is relative to UPLOAD_DIR and never sent to the public API.

import mongoose from "mongoose";

export const PDF_CONTENT_TYPES = ["pyq", "mock_test", "practice_set", "notes", "current_affairs", "syllabus", "other"];
export const PDF_LANGUAGES = ["en", "hi", "bn"];

const pdfSchema = new mongoose.Schema(
  {
    title: { type: String, required: true, trim: true },
    slug: { type: String, required: true, unique: true, trim: true },
    description: { type: String, default: "" },
    category: { type: mongoose.Schema.Types.ObjectId, ref: "Category", required: true, index: true },
    subCategory: { type: String, default: "", trim: true },
    contentType: { type: String, enum: PDF_CONTENT_TYPES, default: "other" },
    language: { type: String, enum: PDF_LANGUAGES, default: "en" },
    year: { type: Number, default: null },
    file: {
      url: { type: String, required: true },
      filePath: { type: String, required: true },
      size: { type: Number, default: 0 },
      pages: { type: Number, default: null },
      originalName: { type: String, default: "" },
    },
    thumbnail: { type: String, default: "" },
    tags: { type: [String], default: [] },
    isFeatured: { type: Boolean, default: false },
    // Published. Every public query filters on this alone.
    isActive: { type: Boolean, default: true },
    // Archived PDFs are always unpublished too (see adminUpdatePdf).
    isArchived: { type: Boolean, default: false },
    views: { type: Number, default: 0 },
    downloads: { type: Number, default: 0 },
    uploadedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true }
);

pdfSchema.index({ isActive: 1, createdAt: -1 });

export default mongoose.model("Pdf", pdfSchema);
