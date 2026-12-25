import express from "express";
import authMiddleware from "../middleware/authMiddleware.js";
import authorize from "../middleware/authorize.js";

import {
  createTest,
  updateTest,
  deleteTest,
  reorderTests,
} from "../controllers/testController.js";

const router = express.Router();

router.use(authMiddleware, authorize("admin"));

router.post("/", createTest);
// Must precede "/:id" so "reorder" is not captured as an id.
router.patch("/reorder", reorderTests);
router.patch("/:id", updateTest);
router.delete("/:id", deleteTest);

export default router;