// routes/questionAdminRoutes.js

import express from "express";
import authMiddleware from "../middleware/authMiddleware.js";
import authorize from "../middleware/authorize.js";
import uploadCsv from "../middleware/uploadCsv.js";
import questionImage from "../middleware/questionImage.js";

import {
  createQuestion,
  updateQuestion,
  deleteQuestion,
  getQuestionsAdmin,
  bulkCreateQuestions,
  downloadBulkTemplate,
} from "../controllers/questionController.js";
import { permanentDeleteQuestion } from "../controllers/permanentDeleteController.js";

const router = express.Router();

router.use(authMiddleware, authorize("admin"));

router.get("/bulk/template", downloadBulkTemplate);
router.post("/bulk", uploadCsv.single("file"), bulkCreateQuestions);
router.post("/", questionImage, createQuestion);
router.get("/", getQuestionsAdmin);
router.patch("/:id", questionImage, updateQuestion);
router.delete("/:id", deleteQuestion); // archives
router.delete("/:id/permanent", permanentDeleteQuestion);

export default router;
