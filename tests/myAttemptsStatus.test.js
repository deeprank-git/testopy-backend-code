import mongoose from "mongoose";
import request from "supertest";
import app from "../app.js";
import { connectTestDb, disconnectTestDb, clearTestDb } from "./testDb.js";
import User from "../models/Users.js";
import Category from "../models/Category.js";
import TestSeries from "../models/TestSeries.js";
import Test from "../models/Test.js";
import TestAttempt from "../models/TestAttempt.js";
import generateToken from "../utils/generateToken.js";

// GET /test-attempts/my-attempts is what the test lists use to show
// "In progress / Resume" — so it must never list an attempt whose time is
// up as resumable, and it says how long an unfinished attempt has left.

beforeAll(connectTestDb);
afterAll(disconnectTestDb);
afterEach(clearTestDb);

const createStudent = () =>
  User.create({ email: `s-${new mongoose.Types.ObjectId()}@example.com`, password: "Passw0rd!" });
const bearer = (user) => `Bearer ${generateToken(user._id.toString(), user.role)}`;

const seedTest = async () => {
  const category = await Category.create({ name: `SSC ${new mongoose.Types.ObjectId()}` });
  const series = await TestSeries.create({
    name: `CGL ${new mongoose.Types.ObjectId()}`,
    category: category._id,
    isPublished: true,
    isActive: true,
  });
  return Test.create({
    title: `CGL Mock ${new mongoose.Types.ObjectId()}`,
    testSeries: series._id,
    sections: [{ name: "A", no_of_questions: 1, no_of_marks: 1, duration: 10 }],
    duration: 10,
    isPublished: true,
    isActive: true,
  });
};
const myAttempts = (user) =>
  request(app).get("/api/test-attempts/my-attempts").set("Authorization", bearer(user));

describe("GET /test-attempts/my-attempts status", () => {
  it("auto-submits an in-progress attempt whose time ran out", async () => {
    const test = await seedTest();
    const user = await createStudent();
    const attempt = await TestAttempt.create({
      user: user._id,
      test: test._id,
      startedAt: new Date(Date.now() - 20 * 60_000),
      expiresAt: new Date(Date.now() - 10 * 60_000),
      totalMarks: 1,
      status: "in-progress",
    });

    const res = await myAttempts(user);
    expect(res.status).toBe(200);
    expect(res.body.data[0].status).toBe("auto-submitted");
    expect(res.body.data[0].remainingSeconds).toBeUndefined();
    expect((await TestAttempt.findById(attempt._id)).status).toBe("auto-submitted");
  });

  it("gives remainingSeconds for running and paused attempts only", async () => {
    const test = await seedTest();
    const user = await createStudent();
    const now = Date.now();
    await TestAttempt.create({
      user: user._id,
      test: test._id,
      startedAt: new Date(now - 60_000),
      expiresAt: new Date(now + 5 * 60_000),
      totalMarks: 1,
      status: "in-progress",
    });
    // Paused 2 minutes ago with 3 minutes left then: stays at ~180s.
    const test2 = await seedTest();
    await TestAttempt.create({
      user: user._id,
      test: test2._id,
      startedAt: new Date(now - 10 * 60_000),
      expiresAt: new Date(now + 60_000),
      pausedAt: new Date(now - 2 * 60_000),
      totalMarks: 1,
      status: "paused",
    });

    const res = await myAttempts(user);
    const byStatus = Object.fromEntries(res.body.data.map((a) => [a.status, a]));
    expect(byStatus["in-progress"].remainingSeconds).toBeGreaterThan(290);
    expect(byStatus["in-progress"].remainingSeconds).toBeLessThanOrEqual(300);
    expect(byStatus.paused.remainingSeconds).toBe(180);
    expect(byStatus.paused.expiresAt).toBeUndefined();
  });
});
