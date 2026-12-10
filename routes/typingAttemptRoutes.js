// routes/typingAttemptRoutes.js

import express from "express";
import authMiddleware, { optionalAuth } from "../middleware/authMiddleware.js";
import { myAttempts, submitAttempt, getAttempt } from "../controllers/typingController.js";

const router = express.Router();

// "/me" must come before "/:id".
router.get("/me", authMiddleware, myAttempts);
router.post("/:id/submit", optionalAuth, submitAttempt);
router.get("/:id", optionalAuth, getAttempt);

export default router;
