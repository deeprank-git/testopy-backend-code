// middleware/questionImage.js
//
// Optional image on a question: multipart field `questionImage`. Plain JSON
// requests (no image) pass straight through.

import fs from "fs";
import path from "path";
import upload from "./upload.js";

const EXTENSIONS = [".jpg", ".jpeg", ".png", ".webp", ".gif"];
const MIME_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"];
const uploadOne = upload.single("questionImage");

const reject = (res, message) => res.status(400).json({ success: false, message });

export default function questionImage(req, res, next) {
  uploadOne(req, res, (err) => {
    if (err) {
      return reject(res, err.code === "LIMIT_FILE_SIZE" ? "Image too large (max 20 MB)" : err.message);
    }
    if (req.file) {
      const { path: file, originalname, mimetype } = req.file;
      // Whatever made the request fail, the question doesn't use this file.
      res.on("finish", () => {
        if (res.statusCode >= 400) fs.unlink(file, () => {});
      });
      // Files are served by extension, so both must be an image type.
      if (!EXTENSIONS.includes(path.extname(originalname).toLowerCase()) || !MIME_TYPES.includes(mimetype)) {
        return reject(res, "The question image must be a JPG, PNG, WebP or GIF file");
      }
    }
    // Multipart fields arrive as strings; Mongoose casts the numbers.
    if (req.is("multipart/form-data")) {
      if (typeof req.body.options === "string") {
        try {
          req.body.options = JSON.parse(req.body.options);
        } catch {
          return reject(res, "options must be a JSON array");
        }
      }
      if (req.body.isActive !== undefined) req.body.isActive = req.body.isActive === "true";
    }
    next();
  });
}
