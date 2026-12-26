import express from "express";
import authMiddleware from "../middleware/authMiddleware.js";
import authorize from "../middleware/authorize.js";
import upload from "../middleware/upload.js";

import {
  createCategory,
  updateCategory,
  deleteCategory,
  reorderCategories
} from "../controllers/categoryController.js";
import { permanentDeleteCategory } from "../controllers/permanentDeleteController.js";

const router = express.Router();

// 🔐 All admin routes
router.use(authMiddleware, authorize("admin"));

const uploadImage = upload.single("categoryImage");

router.post("/", uploadImage, createCategory);
// Must precede "/:id" so "reorder" is not captured as an id.
router.patch("/reorder", reorderCategories);
router.patch("/:id", uploadImage, updateCategory);
router.delete("/:id", deleteCategory); // archives
router.delete("/:id/permanent", permanentDeleteCategory);

export default router;