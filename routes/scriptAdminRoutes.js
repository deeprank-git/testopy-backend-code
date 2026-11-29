// routes/scriptAdminRoutes.js

import express from "express";
import multer from "multer";
import authMiddleware from "../middleware/authMiddleware.js";
import authorize from "../middleware/authorize.js";
import { getCronLog, getRun, listRuns, listScripts, runScript, stopScriptRun } from "../controllers/scriptController.js";

const router = express.Router();

// Files for a run (category logos) are kept in memory, then written to a temp
// folder by the runner. Same 20 MB per-file limit as admin uploads.
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 20 * 1024 * 1024, files: 200 },
}).array("files");

const withFiles = (req, res, next) =>
  upload(req, res, (err) => {
    if (!err) return next();
    const message =
      err.code === "LIMIT_FILE_SIZE"
        ? "Each file must be 20 MB or smaller"
        : err.code === "LIMIT_FILE_COUNT"
          ? "At most 200 files per run"
          : err.message;
    res.status(400).json({ success: false, message });
  });

router.use(authMiddleware, authorize("admin"));

router.get("/", listScripts);
router.get("/runs/:id", getRun);
router.post("/runs/:id/stop", stopScriptRun);
router.get("/:key/runs", listRuns);
router.get("/:key/cron-log", getCronLog);
router.post("/:key/run", withFiles, runScript);

export default router;
