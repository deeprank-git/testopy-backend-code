import mongoose from "mongoose";
import request from "supertest";
import app from "../app.js";
import { connectTestDb, disconnectTestDb, clearTestDb } from "./testDb.js";
import User from "../models/Users.js";
import Category from "../models/Category.js";
import TestSeries from "../models/TestSeries.js";
import Test from "../models/Test.js";
import TestAttempt from "../models/TestAttempt.js";
import ExamAlert from "../models/ExamAlert.js";
import generateToken from "../utils/generateToken.js";

// A test series shows its own logo (image); with none it shows its
// category's. Every response carrying a series gets the result as `logo`,
// while `image` stays the series' own upload (what the admin form edits).

const CAT_LOGO = "/uploads/category_image/ssc.png";
const OWN_LOGO = "/uploads/testseries_image/cgl.png";

beforeAll(connectTestDb);
afterAll(disconnectTestDb);
afterEach(clearTestDb);

const createStudent = () =>
  User.create({ email: `s-${new mongoose.Types.ObjectId()}@example.com`, password: "Passw0rd!" });
const bearer = (user) => `Bearer ${generateToken(user._id.toString(), user.role)}`;

const seed = async () => {
  const category = await Category.create({ name: "SSC Exams", image: CAT_LOGO });
  const live = { category: category._id, isPublished: true, isActive: true };
  const bare = await TestSeries.create({ name: "SSC CHSL", ...live });
  const own = await TestSeries.create({ name: "SSC CGL", image: OWN_LOGO, ...live });
  const section = { name: "A", no_of_questions: 1, no_of_marks: 1, duration: 10 };
  const test = await Test.create({
    title: "CHSL Mock 1",
    testSeries: bare._id,
    sections: [section],
    duration: 10,
    isPublished: true,
    isActive: true,
  });
  return { category, bare, own, test };
};

describe("test series logo falls back to the category logo", () => {
  it("GET /test-series gives each series its own logo or the category's", async () => {
    await seed();
    const res = await request(app).get("/api/test-series");
    expect(res.status).toBe(200);
    const byName = Object.fromEntries(res.body.data.map((s) => [s.name, s]));
    expect(byName["SSC CHSL"].logo).toBe(CAT_LOGO);
    expect(byName["SSC CHSL"].image).toBe("");
    expect(byName["SSC CGL"].logo).toBe(OWN_LOGO);
  });

  it("GET /test-series/:id falls back too, and keeps category as an id", async () => {
    const { bare, own, category } = await seed();
    const a = await request(app).get(`/api/test-series/${bare._id}`);
    expect(a.body.data.logo).toBe(CAT_LOGO);
    expect(a.body.data.image).toBe("");
    expect(a.body.data.category).toBe(String(category._id));
    const b = await request(app).get(`/api/test-series/${own._id}`);
    expect(b.body.data.logo).toBe(OWN_LOGO);
  });

  it("is empty when neither the series nor its category has one", async () => {
    const category = await Category.create({ name: "Banking" });
    const s = await TestSeries.create({ name: "IBPS PO", category: category._id, isPublished: true });
    const res = await request(app).get(`/api/test-series/${s._id}`);
    expect(res.body.data.logo).toBe("");
  });

  it("GET /tests/:id gives the test's series logo", async () => {
    const { test } = await seed();
    const res = await request(app)
      .get(`/api/tests/${test._id}`)
      .set("Authorization", bearer(await createStudent()));
    expect(res.status).toBe(200);
    expect(res.body.data.testSeries.name).toBe("SSC CHSL");
    expect(res.body.data.testSeries.logo).toBe(CAT_LOGO);
  });

  it("GET /test-attempts/my-attempts gives each attempt's series logo", async () => {
    const { test } = await seed();
    const user = await createStudent();
    await TestAttempt.create({
      user: user._id,
      test: test._id,
      startedAt: new Date(),
      expiresAt: new Date(Date.now() + 60_000),
      totalMarks: 1,
      status: "in-progress",
    });
    const res = await request(app)
      .get("/api/test-attempts/my-attempts")
      .set("Authorization", bearer(user));
    expect(res.status).toBe(200);
    expect(res.body.data[0].test.testSeries.logo).toBe(CAT_LOGO);
  });

  it("GET /exam-alerts/:id gives the linked series logo", async () => {
    const { bare, category } = await seed();
    const alert = await ExamAlert.create({
      title: "CHSL form opens",
      type: "exam_date",
      date: new Date("2027-01-10"),
      category: category._id,
      testSeries: bare._id,
    });
    const res = await request(app).get(`/api/exam-alerts/${alert._id}`);
    expect(res.status).toBe(200);
    expect(res.body.data.testSeries.logo).toBe(CAT_LOGO);
  });

  it("GET /search gives matching series their logo", async () => {
    await seed();
    const res = await request(app)
      .get("/api/search?q=SSC")
      .set("Authorization", bearer(await createStudent()));
    const byName = Object.fromEntries(res.body.data.testSeries.map((s) => [s.name, s]));
    expect(byName["SSC CHSL"].logo).toBe(CAT_LOGO);
    expect(byName["SSC CGL"].logo).toBe(OWN_LOGO);
  });
});

describe("PATCH /admin/test-series/:id removeImage", () => {
  const adminBearer = async () => {
    const admin = await User.create({
      email: `a-${new mongoose.Types.ObjectId()}@example.com`,
      password: "Passw0rd!",
      role: "admin",
    });
    return bearer(admin);
  };

  it("clears the series' own logo and deletes its file, so the category logo shows", async () => {
    const fs = await import("fs");
    const path = await import("path");
    const dir = path.join(process.cwd(), "uploads", "testseries_image");
    fs.mkdirSync(dir, { recursive: true });
    const name = `test-remove-${Date.now()}.png`;
    fs.writeFileSync(path.join(dir, name), "x");
    const { category } = await seed();
    const s = await TestSeries.create({
      name: "SSC GD",
      category: category._id,
      image: `/uploads/testseries_image/${name}`,
      isPublished: true,
    });

    const res = await request(app)
      .patch(`/api/admin/test-series/${s._id}`)
      .set("Authorization", await adminBearer())
      .field("removeImage", "true");
    expect(res.status).toBe(200);
    expect(res.body.data.image).toBe("");
    expect((await TestSeries.findById(s._id)).image).toBe("");
    await new Promise((r) => setTimeout(r, 50));
    expect(fs.existsSync(path.join(dir, name))).toBe(false);

    const pub = await request(app).get(`/api/test-series/${s._id}`);
    expect(pub.body.data.logo).toBe(CAT_LOGO);
  });

  it("leaves the logo alone without removeImage", async () => {
    const { own } = await seed();
    const res = await request(app)
      .patch(`/api/admin/test-series/${own._id}`)
      .set("Authorization", await adminBearer())
      .field("isPopular", "true");
    expect(res.status).toBe(200);
    expect(res.body.data.image).toBe(OWN_LOGO);
  });
});
