// middleware/questionImage.js
//
// Optional images on a question: multipart fields `questionImage`,
// `explanationImage` and `optionImage0`…`optionImage4` (by option index).
// Leaves them in req.questionImages =
//   { image: file | undefined, explanationImage: file | undefined, options: { [index]: file } }.
// Plain JSON requests (no images) pass straight through.

import fs from "fs";
import path from "path";
import upload from "./upload.js";

const EXTENSIONS = [".jpg", ".jpeg", ".png", ".webp", ".gif"];
const MIME_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"];
const MAX_OPTIONS = 5;
const uploadImages = upload.fields([
  { name: "questionImage", maxCount: 1 },
  { name: "explanationImage", maxCount: 1 },
  ...Array.from({ length: MAX_OPTIONS }, (_, i) => ({ name: `optionImage${i}`, maxCount: 1 })),
]);

const reject = (res, message) => res.status(400).json({ success: false, message });

export default function questionImage(req, res, next) {
  uploadImages(req, res, (err) => {
    if (err) {
      return reject(res, err.code === "LIMIT_FILE_SIZE" ? "Image too large (max 20 MB)" : err.message);
    }
    const files = Object.values(req.files ?? {}).flat();
    if (files.length) {
      // Whatever made the request fail, the question doesn't use these files.
      res.on("finish", () => {
        if (res.statusCode >= 400) for (const f of files) fs.unlink(f.path, () => {});
      });
      // Files are served by extension, so both must be an image type.
      const isImage = (f) =>
        EXTENSIONS.includes(path.extname(f.originalname).toLowerCase()) && MIME_TYPES.includes(f.mimetype);
      if (!files.every(isImage)) {
        return reject(res, "Question, option and explanation images must be JPG, PNG, WebP or GIF files");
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

    const options = {};
    for (let i = 0; i < MAX_OPTIONS; i++) {
      const file = req.files?.[`optionImage${i}`]?.[0];
      if (!file) continue;
      if (!Array.isArray(req.body.options) || i >= req.body.options.length) {
        return reject(res, `optionImage${i} has no matching entry in options`);
      }
      options[i] = file;
    }
    req.questionImages = {
      image: req.files?.questionImage?.[0],
      explanationImage: req.files?.explanationImage?.[0],
      options,
    };
    next();
  });
}
