// A published test is only open to students while its exam (test series) is
// published and active and that exam's category is active, the same rule the
// exam pages use. Admins can still reach everything.
import mongoose from "mongoose";
import request from "supertest";
import app from "../app.js";
import { connectTestDb, disconnectTestDb, clearTestDb } from "./testDb.js";
import User from "../models/Users.js";
import Category from "../models/Category.js";
import TestSeries from "../models/TestSeries.js";
import Test from "../models/Test.js";
import generateToken from "../utils/generateToken.js";

const section = { name: "Reasoning", no_of_questions: 1, no_of_marks: 1, duration: 10 };
const createUser = (role) =>
  User.create({ email: `${role}-${new mongoose.Types.ObjectId()}@example.com`, password: "Passw0rd!", role });
const bearer = (user) => `Bearer ${generateToken(user._id.toString(), user.role)}`;

// One published test under the given category and series state.
const setup = async ({ category = {}, series = {} } = {}) => {
  const cat = await Category.create({ name: `Cat ${new mongoose.Types.ObjectId()}`, ...category });
  const s = await TestSeries.create({ name: `S ${new mongoose.Types.ObjectId()}`, category: cat._id, isPublished: true, ...series });
  const test = await Test.create({
    title: "Mock 1", testSeries: s._id, duration: 10, sections: [section], isPublished: true, totalQuestions: 1,
  });
  return { cat, series: s, test };
};

const HIDDEN = [
  ["the exam is unpublished", { series: { isPublished: false } }],
  ["the exam is archived", { series: { isActive: false } }],
  ["the category is inactive", { category: { isActive: false } }],
];

let student;
let admin;
beforeAll(connectTestDb);
afterAll(disconnectTestDb);
beforeEach(async () => {
  student = await createUser("student");
  admin = await createUser("admin");
});
afterEach(clearTestDb);

describe("a test in a live exam", () => {
  it("is listed, readable, startable and has a leaderboard", async () => {
    const { test } = await setup();
    const list = await request(app).get("/api/tests");
    expect(list.body.data.map((t) => String(t._id))).toContain(String(test._id));
    expect((await request(app).get(`/api/tests/${test._id}`).set("Authorization", bearer(student))).status).toBe(200);
    const start = await request(app).post("/api/test-attempts/start").set("Authorization", bearer(student)).send({ testId: test._id });
    expect([200, 201]).toContain(start.status);
    expect((await request(app).get(`/api/leaderboard/${test._id}`).set("Authorization", bearer(student))).status).toBe(200);
  });
});

describe.each(HIDDEN)("a published test when %s", (_label, state) => {
  it("is hidden from students everywhere", async () => {
    const { test, series } = await setup(state);

    const list = await request(app).get("/api/tests");
    expect(list.body.data.map((t) => String(t._id))).not.toContain(String(test._id));
    const bySeries = await request(app).get(`/api/tests?testSeries=${series._id}`).set("Authorization", bearer(student));
    expect(bySeries.body.data).toHaveLength(0);

    expect((await request(app).get(`/api/tests/${test._id}`).set("Authorization", bearer(student))).status).toBe(404);
    const start = await request(app).post("/api/test-attempts/start").set("Authorization", bearer(student)).send({ testId: test._id });
    expect(start.status).toBe(404);
    expect((await request(app).get(`/api/leaderboard/${test._id}`).set("Authorization", bearer(student))).status).toBe(404);
  });

  it("is still open to admins", async () => {
    const { test } = await setup(state);
    expect((await request(app).get(`/api/tests/${test._id}`).set("Authorization", bearer(admin))).status).toBe(200);
    const start = await request(app).post("/api/test-attempts/start").set("Authorization", bearer(admin)).send({ testId: test._id });
    expect([200, 201]).toContain(start.status);
  });
});
