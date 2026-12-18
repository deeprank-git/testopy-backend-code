// routes/contentRoutes.js — public reads of admin CMS sections.
import express from "express";
import { getContent } from "../controllers/contentController.js";

const router = express.Router();
router.get("/", getContent);

export default router;
