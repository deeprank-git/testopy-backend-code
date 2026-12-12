// routes/examAlertRoutes.js (public)

import express from "express";
import { optionalAuth } from "../middleware/authMiddleware.js";
import {
  getExamAlertById,
  getExamAlerts,
  getExamAlertSummary,
} from "../controllers/examAlertController.js";

const router = express.Router();

router.use(optionalAuth);
router.get("/", getExamAlerts);
router.get("/summary", getExamAlertSummary);
router.get("/:id", getExamAlertById);

export default router;
