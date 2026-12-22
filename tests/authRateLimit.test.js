// Auth rate limits are switched off for the other test files (tests/env.setup.js
// sets AUTH_RATE_LIMIT=off), so this file switches them back on before the app
// is loaded. Each test file gets a fresh app, so the in-memory counters here
// start at zero.
import { jest } from "@jest/globals";
import request from "supertest";
import { connectTestDb, disconnectTestDb } from "./testDb.js";
import User from "../models/Users.js";

// No real mail: the sign-up flow below sends codes.
const sendSignupOtpEmail = jest.fn(async () => ({ success: true }));
jest.unstable_mockModule("../utils/emailService.js", () => ({
  sendSignupOtpEmail,
  sendPasswordResetOtpEmail: jest.fn(async () => ({ success: true })),
  sendContactNotificationEmail: jest.fn(async () => ({ success: true })),
  sendConfirmationEmail: jest.fn(async () => ({ success: true })),
  verifyEmailService: jest.fn(async () => true),
  default: {},
}));

let app;
beforeAll(async () => {
  process.env.AUTH_RATE_LIMIT = "on";
  process.env.TRUST_PROXY = "1"; // as behind Nginx in production
  ({ default: app } = await import("../app.js"));
  await connectTestDb();
  await User.create({ email: "asha@example.com", password: "Passw0rd!", mobile: "9876543210" });
  await User.create({ email: "ravi@example.com", password: "Passw0rd!", mobile: "9876543211" });
});
afterAll(disconnectTestDb);

// Each test uses its own client IP (via X-Forwarded-For) so the per-IP
// counters don't leak between tests.
let ipCounter = 1;
const newIp = () => `203.0.113.${ipCounter++}`;
const post = (path, body, ip) => request(app).post(path).set("X-Forwarded-For", ip).send(body);

describe("login rate limits", () => {
  it("locks one account after 10 wrong passwords, even from different IPs", async () => {
    for (let i = 0; i < 10; i++) {
      const res = await post("/api/auth/login", { email: "asha@example.com", password: "wrong" }, newIp());
      expect(res.status).toBe(401);
    }
    const blocked = await post("/api/auth/login", { email: "Asha@Example.com ", password: "wrong" }, newIp());
    expect(blocked.status).toBe(429);
    expect(blocked.body.success).toBe(false);
    expect(blocked.body.message).toMatch(/too many/i);
    // The right password is refused too until the window ends.
    const right = await post("/api/auth/login", { email: "asha@example.com", password: "Passw0rd!" }, newIp());
    expect(right.status).toBe(429);
  });

  it("doesn't count successful logins", async () => {
    const ip = newIp();
    for (let i = 0; i < 15; i++) {
      const res = await post("/api/auth/login", { email: "ravi@example.com", password: "Passw0rd!" }, ip);
      expect(res.status).toBe(200);
    }
  });

  it("limits one IP to 30 failed logins across many accounts", async () => {
    const ip = newIp();
    for (let i = 0; i < 30; i++) {
      const res = await post("/api/auth/login", { email: `nobody${i}@example.com`, password: "x" }, ip);
      expect(res.status).not.toBe(429);
    }
    const blocked = await post("/api/auth/login", { email: "someone-else@example.com", password: "x" }, ip);
    expect(blocked.status).toBe(429);
    // Another IP is unaffected.
    const other = await post("/api/auth/login", { email: "someone-else@example.com", password: "x" }, newIp());
    expect(other.status).not.toBe(429);
  });
});

describe("sign-up and password reset rate limits", () => {
  // Bodies here fail validation (no acceptTerms), so no email is sent: the
  // limiters count every request either way.
  const signup = (email) => ({ name: "Asha", email, password: "Passw0rd!", mobile: "9876543210" });

  it("limits sign-up codes to 10 per hour per IP", async () => {
    const ip = newIp();
    for (let i = 0; i < 10; i++) {
      const res = await post("/api/auth/register/send-otp", signup(`new${i}@example.com`), ip);
      expect(res.status).not.toBe(429);
    }
    const blocked = await post("/api/auth/register/send-otp", signup("new-last@example.com"), ip);
    expect(blocked.status).toBe(429);
  });

  it("limits sign-up codes to 10 per hour per email, from any IP", async () => {
    for (let i = 0; i < 10; i++) {
      const res = await post("/api/auth/register/send-otp", signup("target@example.com"), newIp());
      expect(res.status).not.toBe(429);
    }
    const blocked = await post("/api/auth/register/send-otp", signup(" Target@Example.com"), newIp());
    expect(blocked.status).toBe(429);
    expect(blocked.body.message).toMatch(/too many/i);
  });

  it("lets one sign-up use its first code and all 5 resends without hitting a limit", async () => {
    const { default: SignupVerification } = await import("../models/SignupVerification.js");
    const ip = newIp();
    const body = { ...signup("full@example.com"), confirmPassword: "Passw0rd!", gender: "female", acceptTerms: true };
    let res = await post("/api/auth/register/send-otp", body, ip);
    expect(res.status).toBe(200);
    for (let i = 0; i < 5; i++) {
      await SignupVerification.updateMany({}, { $set: { resendAvailableAt: new Date(Date.now() - 1000) } });
      res = await post("/api/auth/register/resend-otp", { email: res.body.email, verificationId: res.body.verificationId }, ip);
      expect(res.status).toBe(200);
    }
    const code = sendSignupOtpEmail.mock.calls.at(-1)[1];
    const done = await post("/api/auth/register/verify-otp", { email: res.body.email, otp: code, verificationId: res.body.verificationId }, ip);
    expect(done.status).toBe(201);
  });

  it("no longer offers sign-up without an email code", async () => {
    const res = await post("/api/auth/register", signup("skip@example.com"), newIp());
    expect(res.status).toBe(404);
  });

  it("limits forgot-password to 5 per 15 minutes per IP", async () => {
    const ip = newIp();
    for (let i = 0; i < 5; i++) {
      const res = await post("/api/auth/forgot-password", { email: `x${i}@example.com` }, ip);
      expect(res.status).not.toBe(429);
    }
    expect((await post("/api/auth/forgot-password", { email: "y@example.com" }, ip)).status).toBe(429);
  });

  it("limits reset-password to 20 per 15 minutes per IP", async () => {
    const ip = newIp();
    for (let i = 0; i < 20; i++) {
      const res = await post("/api/auth/reset-password", { email: "asha@example.com", otp: "000000", newPassword: "Newpass1!" }, ip);
      expect(res.status).not.toBe(429);
    }
    expect((await post("/api/auth/reset-password", { email: "asha@example.com", otp: "000000", newPassword: "Newpass1!" }, ip)).status).toBe(429);
  });
});

describe("security headers (helmet)", () => {
  it("sets them, while still letting the site load uploaded files from another origin", async () => {
    const res = await request(app).get("/api/health");
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    expect(res.headers["x-powered-by"]).toBeUndefined();
    // The frontend (another origin) shows images from /uploads.
    expect(res.headers["cross-origin-resource-policy"]).toBe("cross-origin");
  });
});
