import express from "express";
import { registerUser, loginUser, refreshAccessToken, logoutUser, forgotPassword, resetPassword } from "../controllers/authController.js";
import {
  loginAccountLimiter,
  loginIpLimiter,
  registerLimiter,
  forgotPasswordLimiter,
  resetPasswordLimiter,
} from "../middleware/rateLimit.js";

const router=express.Router();

router.post('/register',registerLimiter,registerUser);
router.post('/login',loginIpLimiter,loginAccountLimiter,loginUser);
router.post('/refresh',refreshAccessToken);
router.post('/logout',logoutUser);
router.post('/forgot-password',forgotPasswordLimiter,forgotPassword);
router.post('/reset-password',resetPasswordLimiter,resetPassword);

export default router;