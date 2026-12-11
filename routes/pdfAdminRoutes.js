// routes/pdfAdminRoutes.js

import express from "express";
import authMiddleware from "../middleware/authMiddleware.js";
import authorize from "../middleware/authorize.js";
import upload from "../middleware/upload.js";
import {
  adminListPdfs,
  adminListSubCategories,
  adminCreatePdf,
  adminUpdatePdf,
  adminDeletePdf,
} from "../controllers/pdfController.js";

const router = express.Router();

router.use(authMiddleware, authorize("admin"));

const multerFields = upload.fields([
  { name: "pdfFile", maxCount: 1 },
  { name: "pdfThumbnail", maxCount: 1 },
]);

// Turn multer errors (size limit, rejected type) into a 400 JSON response.
const uploadFiles = (req, res, next) =>
  multerFields(req, res, (err) => {
    if (!err) return next();
    const message = err.code === "LIMIT_FILE_SIZE" ? "File too large (max 20 MB)" : err.message;
    res.status(400).json({ success: false, message });
  });

router.get("/", adminListPdfs);
router.get("/sub-categories", adminListSubCategories);
router.post("/", uploadFiles, adminCreatePdf);
router.patch("/:id", uploadFiles, adminUpdatePdf);
router.delete("/:id", adminDeletePdf);

export default router;
