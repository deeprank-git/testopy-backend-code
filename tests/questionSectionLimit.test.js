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

const bearer = (user) => `Bearer ${generateToken(user._id.toString(), user.role)}`;

beforeAll(connectTestDb);
afterAll(disconnectTestDb);
afterEach(clearTestDb);

let admin;
let test;

beforeEach(async () => {
  admin = await User.create({
    email: `admin-${new mongoose.Types.ObjectId()}@example.com`,
    password: "Passw0rd!",
    role: "admin",
  });
  const cat = await Category.create({ name: "SSC" });
  const series = await TestSeries.create({ name: "CGL", category: cat._id });
  test = await Test.create({
    title: "Mock 1",
    testSeries: series._id,
    duration: 30,
    sections: [
      { name: "English", no_of_questions: 3, no_of_marks: 3, duration: 15 },
      { name: "Maths", no_of_questions: 2, no_of_marks: 2, duration: 15 },
    ],
  });
});

const csvFor = (sections) => {
  const header = "test,section,questionText,option1,option2,option3,option4,correctAnswer,marks,explanation,order";
  const rows = [];
  for (const [name, count] of Object.entries(sections)) {
    for (let i = 0; i < count; i++) rows.push(`${test._id},${name},${name} Q${i + 1},a,b,c,d,1,1,,`);
  }
  return [header, ...rows].join("\n");
};

const upload = (csv) =>
  request(app)
    .post("/api/admin/questions/bulk")
    .set("Authorization", bearer(admin))
    .attach("file", Buffer.from(csv), "questions.csv");

describe("section question limit — bulk upload", () => {
  it("rejects the whole upload when a section would exceed no_of_questions", async () => {
    const res = await upload(csvFor({ English: 3, Maths: 4 }));

    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/Maths/);
    expect(await Question.countDocuments()).toBe(0);
  });

  it("counts questions already in the section", async () => {
    const mathsId = test.sections.find((s) => s.name === "Maths")._id;
    await Question.create({
      test: test._id, section: mathsId, questionText: "existing",
      options: ["a", "b", "c", "d"].map((text) => ({ text })), correctAnswer: 0,
    });

    const res = await upload(csvFor({ Maths: 2 }));

    expect(res.status).toBe(400);
    expect(await Question.countDocuments()).toBe(1);
  });

  it("accepts an upload that fills sections exactly", async () => {
    const res = await upload(csvFor({ English: 3, Maths: 2 }));

    expect(res.status).toBe(201);
    expect(await Question.countDocuments()).toBe(5);
  });
});

describe("section question limit — single create", () => {
  it("rejects a question when the section is already full", async () => {
    const mathsId = test.sections.find((s) => s.name === "Maths")._id;
    const body = {
      test: test._id, section: mathsId, questionText: "q",
      options: ["a", "b", "c", "d"].map((text) => ({ text })), correctAnswer: 0,
    };
    const post = () => request(app).post("/api/admin/questions").set("Authorization", bearer(admin)).send(body);

    expect((await post()).status).toBe(201);
    expect((await post()).status).toBe(201);
    const res = await post();
    expect(res.status).toBe(400);
    expect(await Question.countDocuments()).toBe(2);
  });
});
