// Sign-up by email code: send-otp → (resend-otp) → verify-otp. The mailer is
// mocked, so the tests read the code that would have been emailed.
import { jest } from "@jest/globals";
import request from "supertest";
import bcrypt from "bcrypt";
import { connectTestDb, disconnectTestDb, clearTestDb } from "./testDb.js";

const sendSignupOtpEmail = jest.fn(async () => ({ success: true }));
jest.unstable_mockModule("../utils/emailService.js", () => ({
  sendSignupOtpEmail,
  sendPasswordResetOtpEmail: jest.fn(async () => ({ success: true })),
  sendContactNotificationEmail: jest.fn(async () => ({ success: true })),
  sendConfirmationEmail: jest.fn(async () => ({ success: true })),
  verifyEmailService: jest.fn(async () => true),
  default: {},
}));

const { default: app } = await import("../app.js");
const { default: User } = await import("../models/Users.js");
const { default: SignupVerification } = await import("../models/SignupVerification.js");
const { maskEmail, OTP_MAX_ATTEMPTS, MAX_RESENDS } = await import("../controllers/signupOtpController.js");

beforeAll(connectTestDb);
afterAll(disconnectTestDb);
afterEach(async () => {
  await clearTestDb();
  sendSignupOtpEmail.mockReset();
  sendSignupOtpEmail.mockImplementation(async () => ({ success: true }));
});

const form = {
  name: "Asha Rao",
  email: "Asha@Example.com",
  mobile: "+91 98765 43210",
  password: "Passw0rd!",
  confirmPassword: "Passw0rd!",
  gender: "female",
  acceptTerms: true,
};
const sendOtp = (body = form) => request(app).post("/api/auth/register/send-otp").send(body);
const resendOtp = (body) => request(app).post("/api/auth/register/resend-otp").send(body);
const verifyOtp = (body) => request(app).post("/api/auth/register/verify-otp").send(body);
const lastCode = () => sendSignupOtpEmail.mock.calls.at(-1)[1];
const wrongCode = (code) => String((Number(code) + 1) % 1000000).padStart(6, "0");

// Moves the open sign-up's cooldown into the past, as if a minute went by.
const skipCooldown = () =>
  SignupVerification.updateMany({}, { $set: { resendAvailableAt: new Date(Date.now() - 1000) } });

describe("POST /api/auth/register/send-otp", () => {
  it("emails a 6-digit code and returns the session, without the code", async () => {
    const res = await sendOtp();
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      email: "asha@example.com",
      maskedEmail: "as**@example.com",
      expiresIn: 600,
      resendIn: 60,
      attemptsAllowed: OTP_MAX_ATTEMPTS,
    });
    expect(res.body.verificationId).toMatch(/^[0-9a-f]{48}$/);

    expect(sendSignupOtpEmail).toHaveBeenCalledTimes(1);
    const [to, code] = sendSignupOtpEmail.mock.calls[0];
    expect(to).toBe("asha@example.com");
    expect(code).toMatch(/^\d{6}$/);
    expect(JSON.stringify(res.body)).not.toContain(code);

    // No account yet; the code is stored hashed, the password bcrypt-hashed.
    expect(await User.countDocuments()).toBe(0);
    const pending = await SignupVerification.findOne({ email: "asha@example.com" });
    expect(pending.otpHash).not.toContain(code);
    expect(await bcrypt.compare("Passw0rd!", pending.passwordHash)).toBe(true);
    expect(pending.mobile).toBe("9876543210");
  });

  it("refuses an email that already has an account", async () => {
    await User.create({ email: "asha@example.com", password: "Passw0rd!", mobile: "9876543210" });
    const res = await sendOtp();
    expect(res.status).toBe(409);
    expect(res.body.code).toBe("EMAIL_REGISTERED");
    expect(sendSignupOtpEmail).not.toHaveBeenCalled();
  });

  it.each([
    ["name", { name: "  " }, /name/i],
    ["email", { email: "not-an-email" }, /email/i],
    ["missing mobile", { mobile: "" }, /mobile/i],
    ["invalid mobile", { mobile: "12345" }, /mobile/i],
    ["short password", { password: "abc", confirmPassword: "abc" }, /6 characters/],
    ["mismatched confirm", { confirmPassword: "different" }, /match/i],
    ["gender", { gender: "robot" }, /gender/i],
    ["terms", { acceptTerms: false }, /terms/i],
  ])("rejects a bad %s without sending mail", async (_label, patch, message) => {
    const res = await sendOtp({ ...form, ...patch });
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(message);
    expect(sendSignupOtpEmail).not.toHaveBeenCalled();
    expect(await SignupVerification.countDocuments()).toBe(0);
  });

  it("won't mail the same address again before the cooldown", async () => {
    await sendOtp();
    const again = await sendOtp();
    expect(again.status).toBe(429);
    expect(again.body.code).toBe("RESEND_TOO_SOON");
    expect(again.body.retryAfter).toBeGreaterThan(0);
    expect(sendSignupOtpEmail).toHaveBeenCalledTimes(1);
  });

  it("replaces the earlier sign-up for the email after the cooldown", async () => {
    const first = await sendOtp();
    await skipCooldown();
    const second = await sendOtp({ ...form, name: "Asha R" });
    expect(second.status).toBe(200);
    expect(await SignupVerification.countDocuments()).toBe(1);
    const old = await verifyOtp({ email: form.email, otp: "123456", verificationId: first.body.verificationId });
    expect(old.body.code).toBe("SESSION_EXPIRED");
  });

  it("sends one email and keeps one sign-up when the form is submitted twice at once", async () => {
    const [a, b] = await Promise.all([sendOtp(), sendOtp()]);
    expect([a.status, b.status].sort()).toEqual([200, 429]);
    expect((a.status === 429 ? a : b).body.code).toBe("RESEND_TOO_SOON");
    expect(sendSignupOtpEmail).toHaveBeenCalledTimes(1);
    expect(await SignupVerification.countDocuments()).toBe(1);
    const ok = a.status === 200 ? a : b;
    const res = await verifyOtp({ email: ok.body.email, otp: lastCode(), verificationId: ok.body.verificationId });
    expect(res.status).toBe(201);
  });

  it("reports a mail failure and keeps nothing", async () => {
    sendSignupOtpEmail.mockRejectedValueOnce(new Error("SMTP down"));
    const res = await sendOtp();
    expect(res.status).toBe(502);
    expect(res.body.code).toBe("EMAIL_FAILED");
    expect(await SignupVerification.countDocuments()).toBe(0);
  });
});

describe("POST /api/auth/register/verify-otp", () => {
  it("creates the student account and signs it in", async () => {
    const { body: session } = await sendOtp({ ...form, role: "admin" });
    const res = await verifyOtp({ email: session.email, otp: lastCode(), verificationId: session.verificationId });
    expect(res.status).toBe(201);
    expect(res.body.token).toBeTruthy();
    expect(res.body.refreshToken).toBeTruthy();
    expect(res.body.user).toMatchObject({
      name: "Asha Rao",
      email: "asha@example.com",
      mobile: "9876543210",
      gender: "female",
      role: "student",
    });

    // The password works for login (hashed once, not twice).
    const login = await request(app).post("/api/auth/login").send({ email: "asha@example.com", password: "Passw0rd!" });
    expect(login.status).toBe(200);
    expect(await SignupVerification.countDocuments()).toBe(0);
  });

  it("can't be used twice", async () => {
    const { body: session } = await sendOtp();
    const body = { email: session.email, otp: lastCode(), verificationId: session.verificationId };
    expect((await verifyOtp(body)).status).toBe(201);
    const again = await verifyOtp(body);
    expect(again.body.code).toBe("SESSION_EXPIRED");
    expect(await User.countDocuments()).toBe(1);
  });

  it("counts wrong codes and locks after the last attempt", async () => {
    const { body: session } = await sendOtp();
    const code = lastCode();
    const wrong = { email: session.email, otp: wrongCode(code), verificationId: session.verificationId };
    for (let left = OTP_MAX_ATTEMPTS - 1; left > 0; left--) {
      const res = await verifyOtp(wrong);
      expect(res.status).toBe(400);
      expect(res.body).toMatchObject({ code: "OTP_INVALID", attemptsLeft: left });
    }
    expect((await verifyOtp(wrong)).body).toMatchObject({ code: "OTP_LOCKED", attemptsLeft: 0 });
    // Even the right code is refused now.
    const right = await verifyOtp({ ...wrong, otp: code });
    expect(right.body.code).toBe("OTP_LOCKED");
    expect(await User.countDocuments()).toBe(0);
  });

  it("refuses an expired code", async () => {
    const { body: session } = await sendOtp();
    await SignupVerification.updateMany({}, { $set: { otpExpiresAt: new Date(Date.now() - 1000) } });
    const res = await verifyOtp({ email: session.email, otp: lastCode(), verificationId: session.verificationId });
    expect(res.body.code).toBe("OTP_EXPIRED");
  });

  it("refuses a code for another sign-up, or with a wrong verificationId", async () => {
    const { body: session } = await sendOtp();
    const code = lastCode();
    expect(
      (await verifyOtp({ email: "other@example.com", otp: code, verificationId: session.verificationId })).body.code,
    ).toBe("SESSION_EXPIRED");
    expect((await verifyOtp({ email: session.email, otp: code, verificationId: "nope" })).body.code).toBe(
      "SESSION_EXPIRED",
    );
  });

  it("rejects a code that isn't 6 digits", async () => {
    const { body: session } = await sendOtp();
    const res = await verifyOtp({ email: session.email, otp: "12ab", verificationId: session.verificationId });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe("OTP_INVALID");
  });

  it("refuses when the email got an account in the meantime", async () => {
    const { body: session } = await sendOtp();
    await User.create({ email: "asha@example.com", password: "Other123!", mobile: "9876543211" });
    const res = await verifyOtp({ email: session.email, otp: lastCode(), verificationId: session.verificationId });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe("EMAIL_REGISTERED");
  });
});

describe("POST /api/auth/register/resend-otp", () => {
  it("waits for the cooldown", async () => {
    const { body: session } = await sendOtp();
    const res = await resendOtp({ email: session.email, verificationId: session.verificationId });
    expect(res.status).toBe(429);
    expect(res.body.code).toBe("RESEND_TOO_SOON");
    expect(res.body.retryAfter).toBeGreaterThan(0);
  });

  it("mails a new code with a new verificationId; only the new pair works", async () => {
    const { body: first } = await sendOtp();
    const firstCode = lastCode();
    await skipCooldown();
    const res = await resendOtp({ email: first.email, verificationId: first.verificationId });
    expect(res.status).toBe(200);
    expect(res.body.verificationId).not.toBe(first.verificationId);
    expect(res.body.resendIn).toBe(60);
    expect(sendSignupOtpEmail).toHaveBeenCalledTimes(2);
    const secondCode = lastCode();

    const old = await verifyOtp({ email: first.email, otp: firstCode, verificationId: first.verificationId });
    expect(old.body.code).toBe("SESSION_EXPIRED");
    if (firstCode !== secondCode) {
      const oldCode = await verifyOtp({ email: first.email, otp: firstCode, verificationId: res.body.verificationId });
      expect(oldCode.body.code).toBe("OTP_INVALID");
    }
    const ok = await verifyOtp({ email: first.email, otp: secondCode, verificationId: res.body.verificationId });
    expect(ok.status).toBe(201);
  });

  it("gives fresh attempts with the new code", async () => {
    const { body: session } = await sendOtp();
    for (let i = 0; i < OTP_MAX_ATTEMPTS; i++) {
      await verifyOtp({ email: session.email, otp: wrongCode(lastCode()), verificationId: session.verificationId });
    }
    await skipCooldown();
    const { body: next } = await resendOtp({ email: session.email, verificationId: session.verificationId });
    const res = await verifyOtp({ email: session.email, otp: lastCode(), verificationId: next.verificationId });
    expect(res.status).toBe(201);
  });

  it(`stops after ${MAX_RESENDS} resends`, async () => {
    let { body: session } = await sendOtp();
    for (let i = 0; i < MAX_RESENDS; i++) {
      await skipCooldown();
      const res = await resendOtp({ email: session.email, verificationId: session.verificationId });
      expect(res.status).toBe(200);
      session = res.body;
    }
    await skipCooldown();
    const res = await resendOtp({ email: session.email, verificationId: session.verificationId });
    expect(res.status).toBe(429);
    expect(res.body.code).toBe("RESEND_LIMIT");
  });

  it("keeps the code already sent working when the new mail fails", async () => {
    const { body: session } = await sendOtp();
    const firstCode = lastCode();
    await skipCooldown();
    sendSignupOtpEmail.mockRejectedValueOnce(new Error("SMTP down"));
    const failed = await resendOtp({ email: session.email, verificationId: session.verificationId });
    expect(failed.status).toBe(502);
    expect(failed.body.code).toBe("EMAIL_FAILED");
    const ok = await verifyOtp({ email: session.email, otp: firstCode, verificationId: session.verificationId });
    expect(ok.status).toBe(201);
  });

  it("lets the resend be tried again straight after a mail failure", async () => {
    const { body: session } = await sendOtp();
    await skipCooldown();
    sendSignupOtpEmail.mockRejectedValueOnce(new Error("SMTP down"));
    await resendOtp({ email: session.email, verificationId: session.verificationId });
    const retry = await resendOtp({ email: session.email, verificationId: session.verificationId });
    expect(retry.status).toBe(200);
    const ok = await verifyOtp({ email: session.email, otp: lastCode(), verificationId: retry.body.verificationId });
    expect(ok.status).toBe(201);
  });

  it("ends the sign-up when the email got an account in the meantime", async () => {
    const { body: session } = await sendOtp();
    await User.create({ email: "asha@example.com", password: "Other123!", mobile: "9876543211" });
    await skipCooldown();
    const res = await resendOtp({ email: session.email, verificationId: session.verificationId });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe("EMAIL_REGISTERED");
  });

  it("reports an unknown sign-up as expired", async () => {
    const res = await resendOtp({ email: "asha@example.com", verificationId: "nope" });
    expect(res.status).toBe(410);
    expect(res.body.code).toBe("SESSION_EXPIRED");
  });
});

describe("maskEmail", () => {
  it.each([
    ["asha.rao@example.com", "as******@example.com"],
    ["ab@x.in", "a*@x.in"],
    ["a@x.in", "a*@x.in"],
  ])("%s -> %s", (email, masked) => expect(maskEmail(email)).toBe(masked));
});
