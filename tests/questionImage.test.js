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

describe("option images", () => {
  const attach = (req, i) => req.attach(`optionImage${i}`, PNG, { filename: "o.png", contentType: "image/png" });
  const optionsJson = (list) => JSON.stringify(list);
  const imagesOf = (res) => res.body.data.options.map((o) => o.image);
  // Options A (image only) and C (text and image).
  const create = () =>
    attach(attach(createWithImage({
      options: optionsJson([{ text: "" }, { text: "2" }, { text: "3" }, { text: "4" }]),
    }), 0), 2);

  it("stores them, and an option may be an image without text", async () => {
    const res = await create();
    expect(res.status).toBe(201);
    const images = imagesOf(res);
    expect(images.map(Boolean)).toEqual([true, false, true, false]);
    expect(new Set([res.body.data.image, images[0], images[2]]).size).toBe(3);
    expect(exists(images[0]) && exists(images[2])).toBe(true);
  });

  it("rejects an option with neither text nor image, and files for options that don't exist", async () => {
    const empty = await createWithImage({ options: optionsJson([{ text: "1" }, { text: " " }, { text: "3" }, { text: "4" }]) });
    expect(empty.status).toBe(400);
    expect(empty.body.message).toMatch(/Option B/);
    expect((await attach(createWithImage(), 4)).status).toBe(400);
    const { _id } = (await createWithImage()).body.data;
    expect((await attach(patch(_id), 0)).status).toBe(400); // no options sent
    expect(await Question.countDocuments()).toBe(1);
    await waitFor(() => newFiles().length === 1);
  });

  it("keeps, moves, replaces and removes them on edit", async () => {
    const created = await create();
    const { _id, image } = created.body.data;
    const [a, , c] = imagesOf(created);

    // Other edits don't touch options.
    expect(imagesOf(await patch(_id).send({ questionText: "Edited" }))).toEqual([a, "", c, ""]);

    // A's image moves to B, C's is replaced, A gets text.
    const edited = await attach(
      patch(_id).field("options", optionsJson([{ text: "1" }, { text: "2", image: a }, { text: "3", image: c }, { text: "4" }])),
      2
    );
    const [, b2, c2] = imagesOf(edited);
    expect(b2).toBe(a);
    expect(c2).not.toBe(c);
    await waitFor(() => !exists(c));
    expect(exists(a) && exists(c2)).toBe(true);

    const cleared = await patch(_id).send({ options: OPTIONS });
    expect(imagesOf(cleared)).toEqual(["", "", "", ""]);
    await waitFor(() => !exists(a) && !exists(c2));
    expect(exists(image)).toBe(true);
  });

  it("ignores a path that isn't one of the question's own option images", async () => {
    const other = (await create()).body.data;
    const { _id } = (await createWithImage()).body.data;
    const res = await patch(_id).send({ options: OPTIONS.map((o) => ({ ...o, image: other.options[0].image })) });
    expect(imagesOf(res)).toEqual(["", "", "", ""]);
  });

  it("duplicating copies them; permanent delete removes them", async () => {
    const original = (await create()).body.data;
    const res = await request(app).post("/api/admin/questions").set("Authorization", admin).send({
      test: test._id, section: test.sections[0]._id, questionText: "Copy", correctAnswer: 0,
      options: original.options.map(({ text, image }) => ({ text, image })),
      copyOptionImagesFrom: original._id,
    });
    expect(res.status).toBe(201);
    const copies = imagesOf(res);
    expect(copies[0] && copies[0] !== original.options[0].image).toBe(true);
    expect(res.body.data.image).toBe("");

    await request(app).delete(`/api/admin/questions/${original._id}/permanent`).set("Authorization", admin);
    await waitFor(() => !exists(original.options[0].image) && !exists(original.options[2].image));
    expect(exists(copies[0]) && exists(copies[2])).toBe(true);
    await request(app).delete(`/api/admin/tests/${test._id}/permanent`).set("Authorization", admin);
    await waitFor(() => newFiles().length === 0);
  });
});

describe("explanation image", () => {
  const png = { filename: "e.png", contentType: "image/png" };
  const create = () => createWithImage().attach("explanationImage", PNG, png);

  it("is stored, kept, replaced and removed without touching the question image", async () => {
    const { _id, image, explanationImage: first } = (await create()).body.data;
    expect(first).toMatch(/^\/uploads\/question_images\//);
    expect(first).not.toBe(image);

    const kept = await patch(_id).send({ explanation: "Because", explanationImage: "/uploads/other.png" });
    expect(kept.body.data).toMatchObject({ explanation: "Because", explanationImage: first, image });

    const second = (await patch(_id).attach("explanationImage", PNG, png)).body.data.explanationImage;
    expect(second).not.toBe(first);
    await waitFor(() => !exists(first));

    const removed = await patch(_id).send({ removeExplanationImage: true });
    expect(removed.body.data).toMatchObject({ explanationImage: "", image });
    await waitFor(() => !exists(second));
    expect(exists(image)).toBe(true);
  });

  it("is copied on duplicate and deleted with the question", async () => {
    const original = (await create()).body.data;
    const copy = await request(app).post("/api/admin/questions").set("Authorization", admin).send({
      test: test._id, section: test.sections[0]._id, questionText: "Copy", options: OPTIONS, correctAnswer: 0,
      copyExplanationImageFrom: original._id,
    });
    expect(copy.body.data.image).toBe("");
    expect(copy.body.data.explanationImage).not.toBe(original.explanationImage);

    await request(app).delete(`/api/admin/questions/${original._id}/permanent`).set("Authorization", admin);
    await waitFor(() => !exists(original.explanationImage));
    expect(exists(copy.body.data.explanationImage)).toBe(true);
    await request(app).delete(`/api/admin/tests/${test._id}/permanent`).set("Authorization", admin);
    await waitFor(() => newFiles().length === 0);
  });

  it("reaches students only with the result, never during the test", async () => {
    const { explanationImage } = (await create()).body.data;
    const as = (r) => r.set("Authorization", student);
    const started = await as(request(app).post("/api/test-attempts/start")).send({ testId: test._id });
    const id = started.body.data._id;
    const during = [
      started,
      await as(request(app).get(`/api/test-attempts/${id}/question/0`)),
      await as(request(app).get(`/api/questions?test=${test._id}`)),
    ];
    for (const res of during) {
      expect(res.status).toBeLessThan(300);
      expect(JSON.stringify(res.body)).not.toContain("explanationImage");
    }
    await as(request(app).post("/api/test-attempts/submit")).send({ attemptId: id });
    const result = await as(request(app).get(`/api/test-attempts/${id}/result`));
    expect(result.body.data.breakdown[0].explanationImage).toBe(explanationImage);
  });
});

it("shows the image to students during the test and in the result", async () => {
  const { image, options } = (
    await createWithImage().attach("optionImage1", PNG, { filename: "o.png", contentType: "image/png" })
  ).body.data;
  const optionImages = ["", options[1].image, "", ""];
  const started = await request(app).post("/api/test-attempts/start").set("Authorization", student).send({ testId: test._id });
  const id = started.body.data._id;
  const q = await request(app).get(`/api/test-attempts/${id}/question/0`).set("Authorization", student);
  expect(q.body.data.question.image).toBe(image);
  expect(q.body.data.question.options.map((o) => o.image)).toEqual(optionImages);

  await request(app).post("/api/test-attempts/submit").set("Authorization", student).send({ attemptId: id });
  const result = await request(app).get(`/api/test-attempts/${id}/result`).set("Authorization", student);
  expect(result.body.data.breakdown[0].image).toBe(image);
  expect(result.body.data.breakdown[0].options.map((o) => o.image)).toEqual(optionImages);
});
