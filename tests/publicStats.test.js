import mongoose from "mongoose";
import request from "supertest";
import app from "../app.js";
import { connectTestDb, disconnectTestDb, clearTestDb } from "./testDb.js";
import User from "../models/Users.js";
import Category from "../models/Category.js";
import TestSeries from "../models/TestSeries.js";
import Test from "../models/Test.js";
import TestAttempt from "../models/TestAttempt.js";
import CurrentAffairs from "../models/CurrentAffairs.js";

beforeAll(connectTestDb);
afterAll(disconnectTestDb);
afterEach(clearTestDb);

const makeUser = (role, extra = {}) =>
  User.create({ email: `${role}-${new mongoose.Types.ObjectId()}@example.com`, password: "Passw0rd!", role, ...extra });

describe("GET /api/stats", () => {
  it("returns zeros on an empty site", async () => {
    const res = await request(app).get("/api/stats");
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({
      students: 0,
      exams: 0,
      tests: 0,
      testsTaken: 0,
      currentAffairs: { total: 0, topics: 0, daysCovered: 0, addedToday: 0 },
    });
  });

  it("counts only public, real data", async () => {
    await makeUser("student");
    await makeUser("student");
    await makeUser("student", { isActive: false });
    await makeUser("admin");

    const cats = await Category.collection.insertMany([
      { name: "SSC", slug: "ssc", isActive: true },
      { name: "Old", slug: "old", isActive: false },
    ]);
    const base = { category: cats.insertedIds[0] };
    const series = await TestSeries.collection.insertMany([
      { ...base, title: "Live", slug: "live", isPublished: true, isActive: true },
      { ...base, title: "Draft", slug: "draft", isPublished: false, isActive: true },
      { ...base, title: "Deleted", slug: "deleted", isPublished: true, isActive: false },
      { category: cats.insertedIds[1], title: "In hidden category", slug: "hidden-cat", isPublished: true, isActive: true },
    ]);
    const [liveSeries, draftSeries, , hiddenCatSeries] = Object.values(series.insertedIds);
    await Test.collection.insertMany([
      { title: "T1", slug: "t1", testSeries: liveSeries, isPublished: true, isActive: true },
      { title: "T2", slug: "t2", testSeries: liveSeries, isPublished: false, isActive: true },
      { title: "In draft exam", slug: "t3", testSeries: draftSeries, isPublished: true, isActive: true },
      { title: "In hidden category", slug: "t4", testSeries: hiddenCatSeries, isPublished: true, isActive: true },
    ]);

    const user = new mongoose.Types.ObjectId();
    await TestAttempt.collection.insertMany([
      { user, status: "completed" },
      { user, status: "auto-submitted" },
      { user, status: "in-progress" },
    ]);

    const now = new Date();
    const lastWeek = new Date(now.getTime() - 7 * 86400000);
    await CurrentAffairs.collection.insertMany([
      { title: "a", date: now, category: "Sports", isPublished: true, isActive: true },
      { title: "b", date: now, category: "Economy", isPublished: true, isActive: true },
      { title: "c", date: lastWeek, category: "Sports", isPublished: true, isActive: true },
      { title: "draft", date: now, category: "Science", isPublished: false, isActive: true },
    ]);

    const res = await request(app).get("/api/stats");
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({
      students: 2,
      exams: 1,
      tests: 1,
      testsTaken: 2,
      currentAffairs: { total: 3, topics: 2, daysCovered: 2, addedToday: 2 },
    });
  });
});
