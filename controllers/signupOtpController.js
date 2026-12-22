// controllers/signupOtpController.js
//
// Sign-up with email verification, in three calls:
//
//   POST /api/auth/register/send-otp    checks the form, mails a 6-digit code.
//                                       No account exists yet.
//   POST /api/auth/register/resend-otp  mails a new code (and a new
//                                       verificationId), after a cooldown.
//   POST /api/auth/register/verify-otp  checks the code, creates the account
//                                       and signs it in (same response as login).
//
// The code itself is never in a response and only its sha256 is stored, like
// the password reset code. The mail goes out from the env-configured sender
// (utils/emailService.js). Error responses carry a `code` the sign-up screen
// acts on: EMAIL_REGISTERED, SESSION_EXPIRED, OTP_INVALID (with attemptsLeft),
// OTP_EXPIRED, OTP_LOCKED, OTP_USED, RESEND_TOO_SOON / RESEND_LIMIT (with
// retryAfter) and EMAIL_FAILED.

import crypto from "crypto";
import bcrypt from "bcrypt";
import User from "../models/Users.js";
import SignupVerification, { ensureSignupIndexes } from "../models/SignupVerification.js";
import generateToken from "../utils/generateToken.js";
import { sendSignupOtpEmail } from "../utils/emailService.js";
import { normalizeMobile } from "../utils/mobile.js";
import { isGender } from "../utils/avatars.js";
import { issueRefreshToken } from "./authController.js";

const MINUTE = 60 * 1000;
export const OTP_TTL_MS = 10 * MINUTE;
export const OTP_MAX_ATTEMPTS = 5;
export const RESEND_COOLDOWN_MS = 60 * 1000;
export const MAX_RESENDS = 5;
// How long a sign-up stays open after the latest code was sent.
const SESSION_TTL_MS = 30 * MINUTE;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const sha256 = (s) => crypto.createHash("sha256").update(String(s)).digest("hex");
const newOtp = () => crypto.randomInt(100000, 1000000).toString();
const newVerificationId = () => crypto.randomBytes(24).toString("hex");
const secondsUntil = (date) => Math.max(0, Math.ceil((new Date(date).getTime() - Date.now()) / 1000));
const str = (v) => (typeof v === "string" ? v.trim() : "");

const fail = (res, status, code, message, extra = {}) =>
  res.status(status).json({ success: false, code, message, ...extra });

/** "asha.rao@example.com" -> "as******@example.com" */
export const maskEmail = (email) => {
  const [local, domain] = String(email).split("@");
  if (!domain) return email;
  const shown = local.slice(0, Math.min(2, Math.max(1, local.length - 1)));
  return `${shown}${"*".repeat(Math.max(1, local.length - shown.length))}@${domain}`;
};

const sessionOf = (v) => ({
  success: true,
  email: v.email,
  maskedEmail: maskEmail(v.email),
  verificationId: v.verificationId,
  expiresIn: secondsUntil(v.otpExpiresAt),
  resendIn: secondsUntil(v.resendAvailableAt),
  attemptsAllowed: OTP_MAX_ATTEMPTS,
});

const emailRegistered = (res) =>
  fail(res, 409, "EMAIL_REGISTERED", "This email is already registered. Please log in instead.");
const sessionExpired = (res) =>
  fail(res, 410, "SESSION_EXPIRED", "This sign-up has expired. Please fill in the form again.");
const emailFailed = (res) =>
  fail(res, 502, "EMAIL_FAILED", "We couldn't send the verification email. Please try again in a few minutes.");

// Finds the open sign-up for this browser, or null when it is gone or over.
const findOpen = async (email, verificationId) => {
  if (!email || !verificationId) return null;
  const v = await SignupVerification.findOne({ email, verificationId });
  return v && v.expiresAt > new Date() ? v : null;
};

// Form checks, in the order the sign-up form shows its fields.
const validateForm = (body) => {
  const name = str(body.name);
  const email = str(body.email).toLowerCase();
  const password = typeof body.password === "string" ? body.password : "";
  if (!name) return { error: "Please enter your full name" };
  if (name.length > 100) return { error: "Name is too long" };
  if (body.gender !== undefined && body.gender !== "" && !isGender(body.gender)) {
    return { error: "Please select a valid gender" };
  }
  if (!email || !EMAIL_RE.test(email) || email.length > 200) return { error: "Please enter a valid email address" };
  if (!str(body.mobile)) return { error: "Mobile number is required" };
  const mobile = normalizeMobile(body.mobile);
  if (!mobile) return { error: "Please enter a valid 10-digit mobile number" };
  if (password.length < 6) return { error: "Password must be at least 6 characters" };
  if (password.length > 128) return { error: "Password is too long" };
  if (body.confirmPassword !== undefined && body.confirmPassword !== password) {
    return { error: "Passwords don't match" };
  }
  if (body.acceptTerms !== true) return { error: "Please accept the Terms & Conditions" };
  return { name, email, mobile, password, gender: body.gender || "" };
};

// POST /api/auth/register/send-otp
export const sendSignupOtp = async (req, res) => {
  try {
    const form = validateForm(req.body ?? {});
    if (form.error) return fail(res, 400, "INVALID_INPUT", form.error);

    if (await User.exists({ email: form.email })) return emailRegistered(res);

    // One open sign-up per email (unique index). Submitting the form again
    // replaces it in one atomic step, but not faster than the resend
    // cooldown, so the form can't be used to flood someone's inbox. While the
    // cooldown runs the filter matches nothing, the upsert's insert hits the
    // unique index, and that is the "too soon" answer. So two submits at once
    // send one email and leave one sign-up.
    await ensureSignupIndexes(); // the unique index must exist first
    const otp = newOtp();
    const now = Date.now();
    let verification;
    try {
      verification = await SignupVerification.findOneAndUpdate(
        {
          email: form.email,
          $or: [{ resendAvailableAt: { $lte: new Date(now) } }, { expiresAt: { $lte: new Date(now) } }],
        },
        {
          $set: {
            verificationId: newVerificationId(),
            name: form.name,
            mobile: form.mobile,
            gender: form.gender,
            passwordHash: await bcrypt.hash(form.password, 10),
            otpHash: sha256(otp),
            otpExpiresAt: new Date(now + OTP_TTL_MS),
            attempts: 0,
            resendCount: 0,
            resendAvailableAt: new Date(now + RESEND_COOLDOWN_MS),
            expiresAt: new Date(now + SESSION_TTL_MS),
          },
        },
        { upsert: true, returnDocument: "after" },
      );
    } catch (error) {
      if (error.code !== 11000) throw error;
      const open = await SignupVerification.findOne({ email: form.email });
      const retryAfter = Math.max(1, secondsUntil(open?.resendAvailableAt ?? now + RESEND_COOLDOWN_MS));
      return fail(res, 429, "RESEND_TOO_SOON", `Please wait ${retryAfter}s before requesting another code.`, {
        retryAfter,
      });
    }

    try {
      await sendSignupOtpEmail(form.email, otp, OTP_TTL_MS / MINUTE);
    } catch (emailError) {
      console.error("Failed to send sign-up OTP email:", emailError);
      // Nothing usable went out: drop it, so the form can be sent again now.
      await SignupVerification.deleteOne({ _id: verification._id, verificationId: verification.verificationId });
      return emailFailed(res);
    }

    return res.status(200).json(sessionOf(verification));
  } catch (error) {
    console.error("send-otp failed:", error);
    return res.status(500).json({ success: false, message: "Server error" });
  }
};

// POST /api/auth/register/resend-otp
export const resendSignupOtp = async (req, res) => {
  try {
    const email = str(req.body?.email).toLowerCase();
    const verificationId = str(req.body?.verificationId);
    const current = await findOpen(email, verificationId);
    if (!current) return sessionExpired(res);

    if (await User.exists({ email })) {
      await SignupVerification.deleteMany({ email });
      return emailRegistered(res);
    }

    if (current.resendCount >= MAX_RESENDS) {
      return fail(res, 429, "RESEND_LIMIT", "Too many codes requested. Please fill in the form again later.", {
        retryAfter: secondsUntil(current.expiresAt),
      });
    }
    if (current.resendAvailableAt > new Date()) {
      const retryAfter = secondsUntil(current.resendAvailableAt);
      return fail(res, 429, "RESEND_TOO_SOON", `Please wait ${retryAfter}s before requesting another code.`, {
        retryAfter,
      });
    }

    // Claim the resend atomically, so two quick clicks send one email.
    const otp = newOtp();
    const now = Date.now();
    const updated = await SignupVerification.findOneAndUpdate(
      {
        _id: current._id,
        verificationId,
        resendAvailableAt: { $lte: new Date(now) },
        resendCount: { $lt: MAX_RESENDS },
      },
      {
        $set: {
          verificationId: newVerificationId(),
          otpHash: sha256(otp),
          otpExpiresAt: new Date(now + OTP_TTL_MS),
          attempts: 0,
          resendAvailableAt: new Date(now + RESEND_COOLDOWN_MS),
          expiresAt: new Date(now + SESSION_TTL_MS),
        },
        $inc: { resendCount: 1 },
      },
      { returnDocument: "after" },
    );
    if (!updated) {
      return fail(res, 429, "RESEND_TOO_SOON", "A new code was just sent. Please check your inbox.", {
        retryAfter: secondsUntil(now + RESEND_COOLDOWN_MS),
      });
    }

    try {
      await sendSignupOtpEmail(email, otp, OTP_TTL_MS / MINUTE);
    } catch (emailError) {
      console.error("Failed to resend sign-up OTP email:", emailError);
      // The new code never arrived: put the earlier code and verificationId
      // back, so the code already in the inbox still works, and lift the
      // cooldown so the next try can go now.
      await SignupVerification.updateOne(
        { _id: updated._id, verificationId: updated.verificationId },
        {
          $set: {
            verificationId,
            otpHash: current.otpHash,
            otpExpiresAt: current.otpExpiresAt,
            attempts: current.attempts,
            expiresAt: current.expiresAt,
            resendAvailableAt: new Date(),
          },
          $inc: { resendCount: -1 },
        },
      );
      return emailFailed(res);
    }

    return res.status(200).json(sessionOf(updated));
  } catch (error) {
    console.error("resend-otp failed:", error);
    return res.status(500).json({ success: false, message: "Server error" });
  }
};

// POST /api/auth/register/verify-otp
export const verifySignupOtp = async (req, res) => {
  try {
    const email = str(req.body?.email).toLowerCase();
    const verificationId = str(req.body?.verificationId);
    const otp = str(req.body?.otp);
    if (!/^\d{6}$/.test(otp)) {
      return fail(res, 400, "OTP_INVALID", "Please enter the 6-digit code from the email.");
    }

    const current = await findOpen(email, verificationId);
    if (!current) return sessionExpired(res);
    if (current.otpExpiresAt <= new Date()) {
      return fail(res, 400, "OTP_EXPIRED", "This code has expired. Request a new one.");
    }

    // Count the guess before checking it, atomically, so parallel requests
    // can't get more than OTP_MAX_ATTEMPTS tries at one code.
    const counted = await SignupVerification.findOneAndUpdate(
      { _id: current._id, verificationId, attempts: { $lt: OTP_MAX_ATTEMPTS } },
      { $inc: { attempts: 1 } },
      { returnDocument: "after" },
    );
    if (!counted) {
      // Either the tries are used up, or a resend just replaced this code.
      if (!(await SignupVerification.exists({ _id: current._id, verificationId }))) return sessionExpired(res);
      return fail(res, 400, "OTP_LOCKED", "Too many incorrect attempts. Request a new code.", { attemptsLeft: 0 });
    }

    const given = Buffer.from(sha256(otp), "hex");
    const expected = Buffer.from(counted.otpHash, "hex");
    if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) {
      const attemptsLeft = Math.max(0, OTP_MAX_ATTEMPTS - counted.attempts);
      if (attemptsLeft === 0) {
        return fail(res, 400, "OTP_LOCKED", "Too many incorrect attempts. Request a new code.", { attemptsLeft });
      }
      return fail(
        res,
        400,
        "OTP_INVALID",
        `That code is incorrect. ${attemptsLeft} attempt${attemptsLeft === 1 ? "" : "s"} left.`,
        { attemptsLeft },
      );
    }

    // Right code. Take the sign-up out atomically, so it creates one account.
    const claimed = await SignupVerification.findOneAndDelete({ _id: counted._id, otpHash: counted.otpHash });
    if (!claimed) return fail(res, 400, "OTP_USED", "This code has already been used.");

    if (await User.exists({ email })) return emailRegistered(res);

    const user = new User({
      name: claimed.name,
      email: claimed.email,
      mobile: claimed.mobile,
      gender: claimed.gender,
      password: claimed.passwordHash,
      lastLogin: new Date(),
    });
    user.$locals.passwordIsHashed = true;
    try {
      await user.save();
    } catch (error) {
      if (error.code === 11000) return emailRegistered(res);
      throw error;
    }
    await SignupVerification.deleteMany({ email });

    const token = generateToken(user._id, user.role);
    const refreshToken = await issueRefreshToken(user._id, req.headers["user-agent"]);

    return res.status(201).json({
      success: true,
      message: "Email verified. Account created!",
      token,
      refreshToken,
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        mobile: user.mobile,
        username: user.username,
        profilePicture: user.profilePicture,
        gender: user.gender,
        avatar: user.avatar,
        role: user.role,
        isActive: user.isActive,
      },
    });
  } catch (error) {
    console.error("verify-otp failed:", error);
    return res.status(500).json({ success: false, message: "Server error" });
  }
};
