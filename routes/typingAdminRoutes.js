// routes/typingAdminRoutes.js

import express from "express";
import authMiddleware from "../middleware/authMiddleware.js";
import authorize from "../middleware/authorize.js";
import upload from "../middleware/upload.js";
import {
  adminListTypingTests,
  adminGetTypingTest,
  adminCreateTypingTest,
  adminUpdateTypingTest,
  adminDeleteTypingTest,
} from "../controllers/typingController.js";

const router = express.Router();

router.use(authMiddleware, authorize("admin"));

const multerThumbnail = upload.single("typingThumbnail");

// Turn multer errors (size limit, rejected type) into a 400 JSON response.
const uploadThumbnail = (req, res, next) =>
  multerThumbnail(req, res, (err) => {
    if (!err) return next();
    const message = err.code === "LIMIT_FILE_SIZE" ? "File too large (max 20 MB)" : err.message;
    res.status(400).json({ success: false, message });
  });

router.get("/", adminListTypingTests);
router.get("/:id", adminGetTypingTest);
router.post("/", uploadThumbnail, adminCreateTypingTest);
router.patch("/:id", uploadThumbnail, adminUpdateTypingTest);
router.delete("/:id", adminDeleteTypingTest);

export default router;
