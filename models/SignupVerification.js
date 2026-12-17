// models/SignupVerification.js
//
// A sign-up waiting for its email code. The account is only created once the
// code is verified, so nothing here is a user yet. Holds the form details
// (password already bcrypt-hashed), the sha256 of the current code and the
// counters that cap guessing and resending. Mongo's TTL index removes a
// record after expiresAt; the controller also checks expiresAt itself, since
// that cleanup runs only about once a minute.

import mongoose from "mongoose";

const signupVerificationSchema = new mongoose.Schema(
  {
    // One open sign-up per address; send-otp relies on this (see the controller).
    email: { type: String, required: true, lowercase: true, trim: true, unique: true },
    // Sent to the browser; ties the code to this sign-up. Replaced on resend.
    verificationId: { type: String, required: true, unique: true },

    name: { type: String, default: "" },
    mobile: { type: String, required: true },
    gender: { type: String, default: "" },
    passwordHash: { type: String, required: true },

    otpHash: { type: String, required: true },
    otpExpiresAt: { type: Date, required: true },
    // Wrong guesses against the current code. Reset when a new code is sent.
    attempts: { type: Number, default: 0 },
    resendCount: { type: Number, default: 0 },
    resendAvailableAt: { type: Date, required: true },

    // The whole sign-up, resends included, ends here.
    expiresAt: { type: Date, required: true, index: { expireAfterSeconds: 0 } },
  },
  { timestamps: true },
);

export default mongoose.model("SignupVerification", signupVerificationSchema);
