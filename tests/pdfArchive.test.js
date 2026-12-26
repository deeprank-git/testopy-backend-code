import mongoose from "mongoose";
import request from "supertest";
import app from "../app.js";
import { connectTestDb, disconnectTestDb, clearTestDb } from "./testDb.js";
import User from "../models/Users.js";
import Category from "../models/Category.js";
import Pdf from "../models/Pdf.js";
import generateToken from "../utils/generateToken.js";

let auth;
let pdf;

const patch = (body) =>
  request(app).patch(`/api/admin/pdfs/${pdf._id}`).set("Authorization", auth).send(body);
const adminTitles = async (status = "") => {
  const res = await request(app).get(`/api/admin/pdfs?status=${status}`).set("Authorization", auth);
  expect(res.body.total).toBe(res.body.data.length);
  return res.body.data.map((p) => p.title).sort();
};
const publicTitles = async () => (await request(app).get("/api/pdfs")).body.data.map((p) => p.title).sort();

beforeAll(connectTestDb);
afterAll(disconnectTestDb);
afterEach(clearTestDb);
beforeEach(async () => {
  const admin = await User.create({ email: "admin@example.com", password: "Passw0rd!", role: "admin" });
  auth = `Bearer ${generateToken(admin._id.toString(), "admin")}`;
  const category = await Category.create({ name: "SSC" });
  const seed = (title, extra = {}) =>
    Pdf.create({
      title,
      slug: title.toLowerCase(),
      category: category._id,
      file: { url: "/uploads/pdfs/none.pdf", filePath: "pdfs/none.pdf" },
      ...extra,
    });
  pdf = await seed("Notes");
  const old = await seed("Paper");
  await seed("Draft", { isActive: false });
  // Saved before isArchived existed.
  await Pdf.collection.updateOne({ _id: old._id }, { $unset: { isArchived: "" } });
});

it("archiving hides it from students and moves it to the archived list", async () => {
  const res = await patch({ isArchived: true });
  expect(res.status).toBe(200);
  expect(res.body.data).toMatchObject({ isArchived: true, isActive: false });

  expect(await publicTitles()).toEqual(["Paper"]);
  expect((await request(app).get("/api/pdfs/notes")).status).toBe(404);
  expect(await adminTitles()).toEqual(["Draft", "Paper"]);
  expect(await adminTitles("published")).toEqual(["Paper"]);
  expect(await adminTitles("draft")).toEqual(["Draft"]);
  expect(await adminTitles("archived")).toEqual(["Notes"]);
});

it("can be edited but not published while archived", async () => {
  await patch({ isArchived: true });
  const res = await patch({ description: "New text", isActive: true });
  expect(res.body.data).toMatchObject({ description: "New text", isArchived: true, isActive: false });
  expect(await publicTitles()).toEqual(["Paper"]);
});

it("restores as a draft that can be published again", async () => {
  await patch({ isArchived: true });
  await patch({ isArchived: false });
  expect(await adminTitles("draft")).toEqual(["Draft", "Notes"]);
  expect(await adminTitles("archived")).toEqual([]);
  await patch({ isActive: true });
  expect(await publicTitles()).toEqual(["Notes", "Paper"]);
});
