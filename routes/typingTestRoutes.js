// routes/typingTestRoutes.js (public; starting works for guests and users)

import express from "express";
import { optionalAuth } from "../middleware/authMiddleware.js";
import {
  listTypingTests,
  getTypingTest,
  getLeaderboard,
  startAttempt,
} from "../controllers/typingController.js";

const router = express.Router();

router.get("/", listTypingTests);
router.get("/:slug/leaderboard", getLeaderboard);
router.post("/:slug/start", optionalAuth, startAttempt);
router.get("/:slug", getTypingTest);

export default router;
