// routes/contentAdminRoutes.js — admin CMS: edit, reset and version history.
import express from "express";
import authMiddleware from "../middleware/authMiddleware.js";
import authorize from "../middleware/authorize.js";
import { listContent, listRevisions, resetContent, saveContent } from "../controllers/contentController.js";

const router = express.Router();
router.use(authMiddleware, authorize("admin"));
router.get("/", listContent);
router.get("/:key/revisions", listRevisions);
router.put("/:key", saveContent);
router.delete("/:key", resetContent);

export default router;
