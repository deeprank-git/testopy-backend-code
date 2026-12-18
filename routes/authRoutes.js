import express from "express";
import { loginUser, refreshAccessToken, logoutUser, forgotPassword, resetPassword } from "../controllers/authController.js";
import { sendSignupOtp, resendSignupOtp, verifySignupOtp } from "../controllers/signupOtpController.js";
import {
  loginAccountLimiter,
  loginIpLimiter,
  registerLimiter,
  signupOtpEmailLimiter,
  resendSignupOtpLimiter,
  verifySignupOtpLimiter,
  forgotPasswordLimiter,
  resetPasswordLimiter,
} from "../middleware/rateLimit.js";

const router=express.Router();

// Sign-up verifies the email first; the account is created by verify-otp.
router.post('/register/send-otp',registerLimiter,signupOtpEmailLimiter,sendSignupOtp);
router.post('/register/resend-otp',resendSignupOtpLimiter,signupOtpEmailLimiter,resendSignupOtp);
router.post('/register/verify-otp',verifySignupOtpLimiter,verifySignupOtp);
router.post('/login',loginIpLimiter,loginAccountLimiter,loginUser);
router.post('/refresh',refreshAccessToken);
router.post('/logout',logoutUser);
router.post('/forgot-password',forgotPasswordLimiter,forgotPassword);
router.post('/reset-password',resetPasswordLimiter,resetPassword);

export default router;
