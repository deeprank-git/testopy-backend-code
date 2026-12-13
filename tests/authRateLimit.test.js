// Auth rate limits are switched off for the other test files (tests/env.setup.js
// sets AUTH_RATE_LIMIT=off), so this file switches them back on before the app
// is loaded. Each test file gets a fresh app, so the in-memory counters here
// start at zero.
import request from "supertest";
import { connectTestDb, disconnectTestDb } from "./testDb.js";
import User from "../models/Users.js";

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
  it("limits sign-ups to 10 per hour per IP", async () => {
    const ip = newIp();
    for (let i = 0; i < 10; i++) {
      const res = await post("/api/auth/register", { email: `new${i}@example.com`, password: "Passw0rd!", mobile: "9876543210" }, ip);
      expect(res.status).not.toBe(429);
    }
    const blocked = await post("/api/auth/register", { email: "new-last@example.com", password: "Passw0rd!", mobile: "9876543210" }, ip);
    expect(blocked.status).toBe(429);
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
