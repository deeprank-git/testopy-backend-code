// middleware/rateLimit.js
//
// Rate limits for the auth endpoints, against password guessing and
// sign-up / reset-email spam. Counters live in memory: right for the single
// PM2 process this runs as. With several processes or servers, each would
// count on its own; move to a shared store (e.g. Redis) then.
//
// Per-IP limits rely on req.ip, which is the real visitor IP only when
// "trust proxy" matches the proxies in front of the app (see app.js).
// Limits are generous on purpose: students at a coaching centre or college
// often share one IP. Set AUTH_RATE_LIMIT=off to disable (the test suite does).

import { rateLimit, ipKeyGenerator } from "express-rate-limit";

const MINUTE = 60 * 1000;
const disabled = () => process.env.AUTH_RATE_LIMIT === "off";

const limiter = ({ windowMs, limit, message, ...rest }) =>
  rateLimit({
    windowMs,
    limit,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    skip: disabled,
    handler: (req, res, _next, options) =>
      res.status(options.statusCode).json({ success: false, message }),
    ...rest,
  });

const emailKey = (req) => String(req.body?.email ?? "").trim().toLowerCase();

// One account: 10 failed logins per 15 minutes, whichever IPs they come from.
// Stops slow guessing spread across many IPs.
export const loginAccountLimiter = limiter({
  windowMs: 15 * MINUTE,
  limit: 10,
  skipSuccessfulRequests: true,
  keyGenerator: (req) => `login:${emailKey(req) || ipKeyGenerator(req.ip)}`,
  message: "Too many failed login attempts for this account. Try again in 15 minutes, or reset your password.",
});

// One IP: 30 failed logins per 15 minutes, across any accounts.
export const loginIpLimiter = limiter({
  windowMs: 15 * MINUTE,
  limit: 30,
  skipSuccessfulRequests: true,
  message: "Too many failed login attempts from this network. Try again in 15 minutes.",
});

export const registerLimiter = limiter({
  windowMs: 60 * MINUTE,
  limit: 10,
  message: "Too many sign-ups from this network. Try again in an hour.",
});

export const forgotPasswordLimiter = limiter({
  windowMs: 15 * MINUTE,
  limit: 5,
  message: "Too many password reset requests. Try again in 15 minutes.",
});

// Reset codes already expire and allow only a few tries each; this caps
// guessing across many codes.
export const resetPasswordLimiter = limiter({
  windowMs: 15 * MINUTE,
  limit: 20,
  message: "Too many password reset attempts. Try again in 15 minutes.",
});

// Sign-up codes. registerLimiter (above) caps sign-ups started per IP; these
// cap mail sent to one address and code guessing. Each code also allows only
// a few tries, and resends have a 60s cooldown and a cap of 5
// (controllers/signupOtpController.js). The per-email limit counts send-otp
// and resend-otp together: one sign-up can use 6 (first code + 5 resends),
// so 10 leaves room to submit the form again once or twice.
export const signupOtpEmailLimiter = limiter({
  windowMs: 60 * MINUTE,
  limit: 10,
  keyGenerator: (req) => `signup-otp:${emailKey(req) || ipKeyGenerator(req.ip)}`,
  message: "Too many verification codes requested for this email. Try again in an hour.",
});

export const resendSignupOtpLimiter = limiter({
  windowMs: 15 * MINUTE,
  limit: 10,
  message: "Too many code requests. Try again in 15 minutes.",
});

export const verifySignupOtpLimiter = limiter({
  windowMs: 15 * MINUTE,
  limit: 30,
  message: "Too many verification attempts. Try again in 15 minutes.",
});
