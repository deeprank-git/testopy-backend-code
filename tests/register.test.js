import request from "supertest";
import app from "../app.js";
import { connectTestDb, disconnectTestDb, clearTestDb } from "./testDb.js";
import User from "../models/Users.js";

beforeAll(connectTestDb);
afterAll(disconnectTestDb);
afterEach(clearTestDb);

const valid = { email: "asha@example.com", password: "Passw0rd!", mobile: "9876543210" };
const register = (body) => request(app).post("/api/auth/register").send(body);

describe("POST /api/auth/register — mobile number", () => {
  it("creates the account with a valid mobile", async () => {
    const res = await register(valid);
    expect(res.status).toBe(201);
    expect(res.body.user.mobile).toBe("9876543210");
  });

  it.each([
    ["+91 98765 43210", "9876543210"],
    ["+91-98765-43210", "9876543210"],
    ["09876543210", "9876543210"],
    [" 98765 43210 ", "9876543210"],
  ])("normalizes %p to 10 digits", async (mobile, stored) => {
    const res = await register({ ...valid, mobile });
    expect(res.status).toBe(201);
    expect((await User.findOne({ email: valid.email })).mobile).toBe(stored);
  });

  it.each([undefined, "", "   "])("rejects a missing mobile (%p)", async (mobile) => {
    const res = await register({ ...valid, mobile });
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/mobile/i);
    expect(await User.countDocuments()).toBe(0);
  });

  it.each(["12345", "5876543210", "98765432101", "abcdefghij"])("rejects an invalid mobile %p", async (mobile) => {
    const res = await register({ ...valid, mobile });
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/mobile/i);
  });
});

describe("POST /api/auth/register — role", () => {
  it("always creates a student, even if a role is sent", async () => {
    const res = await register({ ...valid, role: "admin" });
    expect(res.status).toBe(201);
    expect(res.body.user.role).toBe("student");
    expect((await User.findOne({ email: valid.email })).role).toBe("student");
  });
});
