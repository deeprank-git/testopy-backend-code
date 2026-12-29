import fs from "fs";
import path from "path";
import mongoose from "mongoose";
import request from "supertest";
import app from "../app.js";
import { connectTestDb, disconnectTestDb, clearTestDb } from "./testDb.js";
import User from "../models/Users.js";
import Category from "../models/Category.js";
import TestSeries from "../models/TestSeries.js";
import Test from "../models/Test.js";
import Question from "../models/Question.js";
import TestAttempt from "../models/TestAttempt.js";
import ExamAlert from "../models/ExamAlert.js";
import Pdf from "../models/Pdf.js";
import Report from "../models/Report.js";
import TypingTest from "../models/TypingTest.js";
import { UPLOAD_DIR } from "../middleware/upload.js";
import { syncExamAlerts } from "../scripts/syncExamAlerts.js";
import generateToken from "../utils/generateToken.js";

const createUser = (role) =>
  User.create({
    email: `${role}-${new mongoose.Types.ObjectId()}@example.com`,
    password: "Passw0rd!",
    role,
  });

let admin;
let student;
let category;
let series;
let test;
let question;

const remove = (url, user = admin, query = {}) =>
  request(app)
    .delete(`/api/admin/${url}/permanent`)
    .query(query)
    .set("Authorization", `Bearer ${generateToken(user._id.toString(), user.role)}`);

const makeTest = (title, testSeries = series) =>
  Test.create({
    title,
    testSeries: testSeries._id,
    duration: 10,
    sections: [{ name: "GK", no_of_questions: 1, no_of_marks: 1, duration: 10 }],
  });
const makeQuestion = (t) =>
  Question.create({
    questionText: "2 + 2?",
    options: ["1", "2", "3", "4"].map((text) => ({ text })),
    correctAnswer: 3,
    test: t._id,
    section: t.sections[0]._id,
  });
const attempt = (t) =>
  TestAttempt.create({ user: student._id, test: t._id, startedAt: new Date(), expiresAt: new Date(), status: "completed" });
const counts = async () => ({
  categories: await Category.countDocuments(),
  series: await TestSeries.countDocuments(),
  tests: await Test.countDocuments(),
  questions: await Question.countDocuments(),
});
const makeUpload = (name) => {
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
  const file = path.join(UPLOAD_DIR, `permanent-delete-test-${process.pid}-${name}`);
  fs.writeFileSync(file, "x");
  return { file, url: `/uploads/${path.basename(file)}` };
};

beforeAll(connectTestDb);
afterAll(disconnectTestDb);
afterEach(clearTestDb);
beforeEach(async () => {
  admin = await createUser("admin");
  student = await createUser("student");
  category = await Category.create({ name: "SSC" });
  series = await TestSeries.create({ name: "SSC CGL", category: category._id });
  test = await makeTest("Mock 1");
  question = await makeQuestion(test);
});

describe("deleting content nobody has attempted", () => {
  it("category: removes its exams, tests and questions, and leaves other categories alone", async () => {
    const other = await Category.create({ name: "Banking" });
    const otherSeries = await TestSeries.create({ name: "IBPS PO", category: other._id });
    await makeQuestion(await makeTest("IBPS Mock", otherSeries));
    const alert = await ExamAlert.create({ title: "SSC news", type: "other", date: new Date(), category: category._id });
    const typing = await TypingTest.create({
      title: "SSC typing", slug: "ssc-typing", category: category._id,
      language: "en", keyboardLayout: "qwerty", passage: "The quick brown fox.",
    });

    const res = await remove(`categories/${category._id}`);
    expect(res.status).toBe(200);
    expect(await counts()).toEqual({ categories: 1, series: 1, tests: 1, questions: 1 });
    // Not part of the category: kept, without it.
    expect((await ExamAlert.findById(alert._id)).category).toBeNull();
    expect((await TypingTest.findById(typing._id)).category).toBeNull();
  });

  it("series: removes its tests, alerts and files", async () => {
    const image = makeUpload("logo.png");
    const shared = makeUpload("shared.pdf");
    await TestSeries.updateOne({ _id: series._id }, { image: image.url, notificationPdf: shared.url });
    await TestSeries.create({ name: "CHSL", category: category._id, notificationPdf: shared.url });
    await ExamAlert.create({ title: "Exam", type: "exam_date", date: new Date(), testSeries: series._id, dateLabel: "Exam" });
    try {
      const res = await remove(`test-series/${series._id}`);
      expect(res.status).toBe(200);
      expect(await counts()).toEqual({ categories: 1, series: 1, tests: 0, questions: 0 });
      expect(await ExamAlert.countDocuments()).toBe(0);
      expect(fs.existsSync(image.file)).toBe(false);
      expect(fs.existsSync(shared.file)).toBe(true); // another exam still uses it
    } finally {
      fs.rmSync(image.file, { force: true });
      fs.rmSync(shared.file, { force: true });
    }
  });

  it("test: removes its questions and recounts the series", async () => {
    await makeTest("Mock 2");
    const res = await remove(`tests/${test._id}`);
    expect(res.status).toBe(200);
    expect(await counts()).toEqual({ categories: 1, series: 1, tests: 1, questions: 0 });
    expect((await TestSeries.findById(series._id)).totalTests).toBe(1);
  });

  it("question: removes it with its reports and updates the test totals", async () => {
    await makeQuestion(test);
    await Report.create({ user: student._id, question: question._id, test: test._id, reason: "Wrong" });
    const res = await remove(`questions/${question._id}`);
    expect(res.status).toBe(200);
    expect(await Question.findById(question._id)).toBeNull();
    expect(await Report.countDocuments()).toBe(0);
    expect((await Test.findById(test._id)).totalQuestions).toBe(1);
  });
});

describe("content students have attempted", () => {
  it("is never deleted, at any level, and the message names the test", async () => {
    await makeTest("Mock 2"); // an unattempted sibling must survive too
    await attempt(test);
    const before = await counts();
    for (const url of [
      `categories/${category._id}`,
      `test-series/${series._id}`,
      `tests/${test._id}`,
      `questions/${question._id}`,
    ]) {
      const res = await remove(url);
      expect(res.status).toBe(409);
      expect(res.body.message).toContain("Mock 1");
    }
    expect(await counts()).toEqual(before);
    expect(await TestAttempt.countDocuments()).toBe(1);
  });

  it("a test goes with its attempts only when their exact number is confirmed", async () => {
    const other = await makeTest("Mock 2");
    await attempt(other);
    await attempt(test);
    await TestAttempt.create({ user: admin._id, test: test._id, startedAt: new Date(), expiresAt: new Date(), status: "completed" });
    const url = `tests/${test._id}`;

    expect((await remove(url)).body.attempts).toEqual({ total: 2, students: 1 });
    for (const deleteAttempts of ["1", "true", ""]) {
      expect((await remove(url, admin, { deleteAttempts })).status).toBe(409);
    }
    expect((await remove(url, student, { deleteAttempts: 2 })).status).toBe(403);
    expect(await TestAttempt.countDocuments()).toBe(3);

    expect((await remove(url, admin, { deleteAttempts: 2 })).status).toBe(200);
    expect(await Test.findById(test._id)).toBeNull();
    expect((await TestAttempt.find()).map((a) => String(a.test))).toEqual([String(other._id)]);
  });

  it("exams, categories and questions can't be deleted with attempts", async () => {
    await attempt(test);
    for (const url of [`categories/${category._id}`, `test-series/${series._id}`, `questions/${question._id}`]) {
      const res = await remove(url, admin, { deleteAttempts: 1 });
      expect(res.status).toBe(409);
      expect(res.body.attempts).toBeUndefined();
    }
    expect(await TestAttempt.countDocuments()).toBe(1);
  });
});

it("a category with study material is not deleted", async () => {
  await Pdf.collection.insertOne({ title: "Notes", slug: "notes", category: category._id });
  const res = await remove(`categories/${category._id}`);
  expect(res.status).toBe(409);
  expect(res.body.message).toMatch(/study material/i);
  expect(await counts()).toEqual({ categories: 1, series: 1, tests: 1, questions: 1 });
});

describe("exam alerts", () => {
  const adminList = () =>
    request(app)
      .get("/api/admin/exam-alerts")
      .set("Authorization", `Bearer ${generateToken(admin._id.toString(), "admin")}`);

  it("deletes an alert written by an admin", async () => {
    const alert = await ExamAlert.create({ title: "News", type: "other", date: new Date() });
    expect((await remove(`exam-alerts/${alert._id}`)).status).toBe(200);
    expect(await ExamAlert.countDocuments()).toBe(0);
  });

  it("does not let the sync bring back a deleted alert", async () => {
    await TestSeries.updateOne(
      { _id: series._id },
      { isPublished: true, importantDates: { "Exam date": { from: "2030-01-10", to: "2030-01-10" } } }
    );
    await syncExamAlerts({ notify: false });
    const [alert] = (await adminList()).body.data;

    expect((await remove(`exam-alerts/${alert._id}`)).status).toBe(200);
    const stats = await syncExamAlerts({ notify: false });

    expect(stats.created + stats.updated).toBe(0);
    expect((await adminList()).body.data).toEqual([]);
    expect((await request(app).get("/api/exam-alerts")).body.data).toEqual([]);
    expect((await remove(`exam-alerts/${alert._id}`)).status).toBe(404);
  });
});

describe.each(["categories", "test-series", "tests", "questions", "exam-alerts"])("%s", (base) => {
  it("answers 404 for unknown and malformed ids", async () => {
    expect((await remove(`${base}/${new mongoose.Types.ObjectId()}`)).status).toBe(404);
    expect((await remove(`${base}/nope`)).status).toBe(404);
  });
  it("is admin-only", async () => {
    expect((await remove(`${base}/${new mongoose.Types.ObjectId()}`, student)).status).toBe(403);
  });
});
