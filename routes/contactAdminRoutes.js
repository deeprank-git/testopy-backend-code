// routes/contactAdminRoutes.js

import express from "express";
import authMiddleware from "../middleware/authMiddleware.js";
import authorize from "../middleware/authorize.js";
import {
  getContactMessages,
  updateContactMessage,
  deleteContactMessage,
} from "../controllers/contactController.js";

const router = express.Router();

router.use(authMiddleware, authorize("admin"));

router.get("/", getContactMessages);
router.patch("/:id", updateContactMessage);
router.delete("/:id", deleteContactMessage);

export default router;
