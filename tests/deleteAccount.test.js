import mongoose from "mongoose";
import request from "supertest";
import app from "../app.js";
import { connectTestDb, disconnectTestDb, clearTestDb } from "./testDb.js";
import User from "../models/Users.js";
import TestAttempt from "../models/TestAttempt.js";
import TypingAttempt from "../models/TypingAttempt.js";
import StreakActivity from "../models/StreakActivity.js";
import Report from "../models/Report.js";
import Notification from "../models/Notification.js";
import RefreshToken from "../models/RefreshToken.js";
import generateToken from "../utils/generateToken.js";

const createUser = (role = "student") =>
  User.create({ email: `${role}-${new mongoose.Types.ObjectId()}@example.com`, password: "Passw0rd!", role });
const bearer = (user) => `Bearer ${generateToken(user._id.toString(), user.role)}`;
const del = (user, body) => request(app).delete("/api/users/me").set("Authorization", bearer(user)).send(body);

// Rows the account owns, inserted raw so the test doesn't depend on each
// model's other required fields.
const seedOwnData = async (user) => {
  const u = user._id;
  await TestAttempt.collection.insertOne({ user: u });
  await TypingAttempt.collection.insertOne({ user: u });
  await StreakActivity.collection.insertOne({ user: u, date: new Date("2026-12-01") });
  await Report.collection.insertOne({ user: u });
  await Notification.collection.insertOne({ user: u, title: "Just for you", message: "x" });
  await RefreshToken.collection.insertOne({ user: u, token: `t-${u}` });
};
const counts = async (u) => ({
  attempts: await TestAttempt.countDocuments({ user: u }),
  typing: await TypingAttempt.countDocuments({ user: u }),
  streaks: await StreakActivity.countDocuments({ user: u }),
  reports: await Report.countDocuments({ user: u }),
  notifications: await Notification.countDocuments({ user: u }),
  tokens: await RefreshToken.countDocuments({ user: u }),
  readBy: await Notification.countDocuments({ readBy: u }),
});

beforeAll(connectTestDb);
afterAll(disconnectTestDb);
afterEach(clearTestDb);

describe("DELETE /api/users/me", () => {
  it("deletes the account and everything it owns, leaving other users alone", async () => {
    const me = await createUser();
    const other = await createUser();
    await seedOwnData(me);
    await seedOwnData(other);
    const broadcast = await Notification.create({ user: null, title: "All", message: "x", readBy: [me._id, other._id] });

    const res = await del(me, { password: "Passw0rd!" });
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);

    expect(await User.findById(me._id)).toBeNull();
    expect(await counts(me._id)).toEqual({ attempts: 0, typing: 0, streaks: 0, reports: 0, notifications: 0, tokens: 0, readBy: 0 });
    // The broadcast itself stays, for everyone else.
    expect((await Notification.findById(broadcast._id)).readBy.map(String)).toEqual([String(other._id)]);
    expect(await counts(other._id)).toEqual({ attempts: 1, typing: 1, streaks: 1, reports: 1, notifications: 1, tokens: 1, readBy: 1 });
  });

  it("can't log in or use the old token afterwards", async () => {
    const me = await createUser();
    await del(me, { password: "Passw0rd!" });
    const login = await request(app).post("/api/auth/login").send({ email: me.email, password: "Passw0rd!" });
    expect(login.status).toBe(401);
    const getMe = await request(app).get("/api/users/me").set("Authorization", bearer(me));
    expect(getMe.status).toBe(401);
  });

  it("needs the current password", async () => {
    const me = await createUser();
    const missing = await del(me, {});
    expect(missing.status).toBe(400);
    const wrong = await del(me, { password: "nope" });
    expect(wrong.status).toBe(400);
    expect(wrong.body.message).toMatch(/password is incorrect/i);
    expect(await User.findById(me._id)).not.toBeNull();
  });

  it("refuses for admins", async () => {
    const admin = await createUser("admin");
    const res = await del(admin, { password: "Passw0rd!" });
    expect(res.status).toBe(403);
    expect(await User.findById(admin._id)).not.toBeNull();
  });

  it("needs a login", async () => {
    const res = await request(app).delete("/api/users/me").send({ password: "Passw0rd!" });
    expect(res.status).toBe(401);
  });
});
