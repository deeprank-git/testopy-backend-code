import fs from "fs";
import mongoose from "mongoose";
import request from "supertest";
import app from "../app.js";
import { connectTestDb, disconnectTestDb, clearTestDb } from "./testDb.js";
import User from "../models/Users.js";
import Category from "../models/Category.js";
import TestSeries from "../models/TestSeries.js";
import Test from "../models/Test.js";
import Question from "../models/Question.js";
import generateToken from "../utils/generateToken.js";
import { UPLOAD_DIR, uploadPathFromUrl } from "../middleware/upload.js";

const PNG = Buffer.from("89504e470d0a1a0a", "hex");
const DIR = `${UPLOAD_DIR}/question_images`;
const OPTIONS = ["1", "2", "3", "4"].map((text) => ({ text }));

let admin;
let student;
let test;
let filesBefore;

const makeUser = async (role) => {
  const user = await User.create({
    email: `${role}-${new mongoose.Types.ObjectId()}@example.com`,
    password: "Passw0rd!",
    role,
  });
  return `Bearer ${generateToken(user._id.toString(), role)}`;
};
const files = () => (fs.existsSync(DIR) ? fs.readdirSync(DIR) : []);
const newFiles = () => files().filter((f) => !filesBefore.includes(f));
const exists = (url) => fs.existsSync(uploadPathFromUrl(url));
// Files are removed just after the response is sent.
const waitFor = async (check) => {
  for (let i = 0; i < 40 && !check(); i++) await new Promise((r) => setTimeout(r, 25));
  expect(check()).toBe(true);
};

const createWithImage = (fields = {}, name = "figure.png", type = "image/png") => {
  let req = request(app).post("/api/admin/questions").set("Authorization", admin);
  const all = {
    test: String(test._id),
    section: String(test.sections[0]._id),
    questionText: "What is the area of the figure?",
    options: JSON.stringify(OPTIONS),
    correctAnswer: "1",
    marks: "2",
    ...fields,
  };
  for (const [k, v] of Object.entries(all)) req = req.field(k, v);
  return req.attach("questionImage", PNG, { filename: name, contentType: type });
};
const patch = (id) => request(app).patch(`/api/admin/questions/${id}`).set("Authorization", admin);

beforeAll(connectTestDb);
afterAll(disconnectTestDb);
beforeEach(async () => {
  filesBefore = files();
  admin = await makeUser("admin");
  student = await makeUser("student");
  const category = await Category.create({ name: "SSC" });
  const series = await TestSeries.create({ name: "CGL", category: category._id, isPublished: true });
  test = await Test.create({
    title: "Mock 1",
    testSeries: series._id,
    isPublished: true,
    duration: 10,
    sections: [{ name: "Maths", no_of_questions: 3, no_of_marks: 3, duration: 10 }],
  });
});
afterEach(async () => {
  for (const f of newFiles()) fs.rmSync(`${DIR}/${f}`, { force: true });
  await clearTestDb();
});

it("creates a question with an image", async () => {
  const res = await createWithImage();
  expect(res.status).toBe(201);
  expect(res.body.data).toMatchObject({ correctAnswer: 1, marks: 2 });
  expect(res.body.data.options.map((o) => o.text)).toEqual(["1", "2", "3", "4"]);
  expect(res.body.data.image).toMatch(/^\/uploads\/question_images\//);
  expect(exists(res.body.data.image)).toBe(true);
});

it("still accepts plain JSON, without an image, and ignores a client-set path", async () => {
  const res = await request(app).post("/api/admin/questions").set("Authorization", admin).send({
    test: test._id, section: test.sections[0]._id, questionText: "2+2?", options: OPTIONS, correctAnswer: 3,
    image: "/uploads/other.png",
  });
  expect(res.status).toBe(201);
  expect(res.body.data.image).toBe("");
});

it("keeps, replaces and removes the image on edit", async () => {
  const { _id, image: first } = (await createWithImage()).body.data;

  const kept = await patch(_id).send({ questionText: "Edited", image: "/uploads/other.png" });
  expect(kept.body.data).toMatchObject({ questionText: "Edited", image: first });

  const replaced = await patch(_id).attach("questionImage", PNG, { filename: "b.png", contentType: "image/png" });
  const second = replaced.body.data.image;
  expect(second).not.toBe(first);
  expect(exists(second)).toBe(true);
  await waitFor(() => !exists(first));

  const removed = await patch(_id).send({ removeImage: true });
  expect(removed.body.data.image).toBe("");
  await waitFor(() => !exists(second));
});

it("rejects other file types and leaves no file behind", async () => {
  for (const [name, type] of [["a.pdf", "application/pdf"], ["a.html", "image/png"], ["a.svg", "image/svg+xml"]]) {
    const res = await createWithImage({}, name, type);
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/JPG, PNG, WebP or GIF/);
  }
  expect(await Question.countDocuments()).toBe(0);
  await waitFor(() => newFiles().length === 0);
});

it("removes the upload when the question itself is rejected", async () => {
  const res = await createWithImage({ section: String(new mongoose.Types.ObjectId()) });
  expect(res.status).toBe(400);
  expect((await createWithImage({ options: "not json" })).status).toBe(400);
  await waitFor(() => newFiles().length === 0);
});

it("duplicating copies the file, so deleting one keeps the other's image", async () => {
  const original = (await createWithImage()).body.data;
  const copy = await request(app).post("/api/admin/questions").set("Authorization", admin).send({
    test: test._id, section: test.sections[0]._id, questionText: "Copy", options: OPTIONS, correctAnswer: 0,
    copyImageFrom: original._id,
  });
  expect(copy.status).toBe(201);
  expect(copy.body.data.image).not.toBe(original.image);
  expect(exists(copy.body.data.image)).toBe(true);

  await request(app).delete(`/api/admin/questions/${original._id}/permanent`).set("Authorization", admin);
  await waitFor(() => !exists(original.image));
  expect(exists(copy.body.data.image)).toBe(true);

  await request(app).delete(`/api/admin/tests/${test._id}/permanent`).set("Authorization", admin);
  await waitFor(() => newFiles().length === 0);
});

it("shows the image to students during the test and in the result", async () => {
  const { image } = (await createWithImage()).body.data;
  const started = await request(app).post("/api/test-attempts/start").set("Authorization", student).send({ testId: test._id });
  const id = started.body.data._id;
  const q = await request(app).get(`/api/test-attempts/${id}/question/0`).set("Authorization", student);
  expect(q.body.data.question.image).toBe(image);

  await request(app).post("/api/test-attempts/submit").set("Authorization", student).send({ attemptId: id });
  const result = await request(app).get(`/api/test-attempts/${id}/result`).set("Authorization", student);
  expect(result.body.data.breakdown[0].image).toBe(image);
});
