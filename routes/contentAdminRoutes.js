// routes/contentAdminRoutes.js — admin CMS: edit, reset and version history.
import express from "express";
import authMiddleware from "../middleware/authMiddleware.js";
import authorize from "../middleware/authorize.js";
import {
  listContent,
  listEmailSections,
  listRevisions,
  previewEmail,
  resetContent,
  saveContent,
} from "../controllers/contentController.js";

const router = express.Router();
router.use(authMiddleware, authorize("admin"));
router.get("/", listContent);
// Before the /:key routes, so "emails" isn't read as a section key.
router.get("/emails", listEmailSections);
router.post("/emails/:key/preview", previewEmail);
router.get("/:key/revisions", listRevisions);
router.put("/:key", saveContent);
router.delete("/:key", resetContent);

export default router;
