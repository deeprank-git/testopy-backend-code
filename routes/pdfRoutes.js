// routes/pdfRoutes.js (public — no login required)

import express from "express";
import { listPdfs, getPdfBySlug, downloadPdf } from "../controllers/pdfController.js";

const router = express.Router();

router.get("/", listPdfs);
router.get("/:slug/download", downloadPdf);
router.get("/:slug", getPdfBySlug);

export default router;
