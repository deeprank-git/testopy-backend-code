import mongoose from "mongoose";
import request from "supertest";
import app from "../app.js";
import { connectTestDb, disconnectTestDb, clearTestDb } from "./testDb.js";
import User from "../models/Users.js";
import Category from "../models/Category.js";
import TestSeries from "../models/TestSeries.js";
import Test from "../models/Test.js";
import generateToken from "../utils/generateToken.js";

const createUser = (role) =>
  User.create({
    email: `${role}-${new mongoose.Types.ObjectId()}@example.com`,
    password: "Passw0rd!",
    role,
  });
const bearer = (user) => `Bearer ${generateToken(user._id.toString(), user.role)}`;

const SECTIONS = [{ name: "Reasoning", no_of_questions: 10, no_of_marks: 10, duration: 10 }];
const live = { isActive: true, isPublished: true };

let admin;
let category;
let series;

beforeAll(connectTestDb);
afterAll(disconnectTestDb);
afterEach(clearTestDb);
beforeEach(async () => {
  admin = await createUser("admin");
  category = await Category.create({ name: "SSC" });
  series = await TestSeries.create({ name: "SSC CGL", category: category._id, ...live });
});

const makeSeries = (name, extra = {}) =>
  TestSeries.create({ name, category: category._id, ...live, ...extra });
const makeTest = (title, extra = {}) =>
  Test.create({ title, testSeries: series._id, duration: 10, sections: SECTIONS, ...live, ...extra });

const seriesNames = async () =>
  (await request(app).get(`/api/test-series?category=${category._id}`)).body.data.map((s) => s.name);
const testTitles = async () =>
  (await request(app).get(`/api/tests?testSeries=${series._id}`)).body.data.map((t) => t.title);

describe("test series ordering", () => {
  it("sorts by order, then newest first", async () => {
    await makeSeries("Last", { order: 5 });
    await makeSeries("Newer", { createdAt: new Date(Date.now() + 60_000) });
    expect(await seriesNames()).toEqual(["Newer", "SSC CGL", "Last"]);
  });

  it("appends a new series to the end of its own category", async () => {
    const other = await Category.create({ name: "Banking" });
    await makeSeries("IBPS PO", { category: other._id, order: 40 });
    await makeSeries("CHSL", { order: 5 });

    const res = await request(app)
      .post("/api/admin/test-series")
      .set("Authorization", bearer(admin))
      .field("name", "MTS")
      .field("category", String(category._id));

    expect(res.status).toBe(201);
    expect(res.body.data.order).toBe(6);
  });

  it("saves a dragged sequence", async () => {
    const b = await makeSeries("B");
    const c = await makeSeries("C");
    const res = await request(app)
      .patch("/api/admin/test-series/reorder")
      .set("Authorization", bearer(admin))
      .send({ ids: [c._id, series._id, b._id] });
    expect(res.status).toBe(200);
    expect(await seriesNames()).toEqual(["C", "SSC CGL", "B"]);
  });
});

describe("test ordering", () => {
  it("sorts by order, then title with numbers in number order", async () => {
    await makeTest("First", { order: -1 });
    await makeTest("Mock 10");
    await makeTest("Mock 2");
    expect(await testTitles()).toEqual(["First", "Mock 2", "Mock 10"]);
  });

  it("returns createdAt, which the student 'Latest first' sort needs", async () => {
    await makeTest("Mock 1");
    const res = await request(app).get("/api/tests");
    expect(res.body.data[0].createdAt).toBeTruthy();
  });

  it("appends a new test after existing ones, even those saved before `order` existed", async () => {
    const old = await makeTest("Zeta");
    await Test.collection.updateOne({ _id: old._id }, { $unset: { order: "" } });

    const res = await request(app)
      .post("/api/admin/tests")
      .set("Authorization", bearer(admin))
      .send({ title: "Alpha", testSeries: series._id, sections: SECTIONS, isPublished: true });

    expect(res.status).toBe(201);
    expect(res.body.data.order).toBe(1);
    expect(await testTitles()).toEqual(["Zeta", "Alpha"]);
  });

  it("saves a dragged sequence", async () => {
    const [a, b, c] = [await makeTest("A"), await makeTest("B"), await makeTest("C")];
    const res = await request(app)
      .patch("/api/admin/tests/reorder")
      .set("Authorization", bearer(admin))
      .send({ ids: [c._id, a._id, b._id] });
    expect(res.status).toBe(200);
    expect(await testTitles()).toEqual(["C", "A", "B"]);
  });
});

describe.each(["test-series", "tests"])("PATCH /api/admin/%s/reorder", (path) => {
  it("rejects a missing or invalid ids list", async () => {
    for (const body of [{}, { ids: "x" }, { ids: ["not-an-id"] }]) {
      const res = await request(app)
        .patch(`/api/admin/${path}/reorder`)
        .set("Authorization", bearer(admin))
        .send(body);
      expect(res.status).toBe(400);
    }
  });

  it("is admin-only", async () => {
    const student = await createUser("student");
    const res = await request(app)
      .patch(`/api/admin/${path}/reorder`)
      .set("Authorization", bearer(student))
      .send({ ids: [] });
    expect(res.status).toBe(403);
  });
});
