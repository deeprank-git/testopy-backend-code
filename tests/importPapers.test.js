import fs from "fs";
import os from "os";
import path from "path";
import app from "../app.js";
import { connectTestDb, disconnectTestDb, clearTestDb } from "./testDb.js";
import User from "../models/Users.js";
import Category from "../models/Category.js";
import TestSeries from "../models/TestSeries.js";
import Test from "../models/Test.js";
import Question from "../models/Question.js";
import {
  apiClient, checkPaper, metaFor, parseArgs, parseDriveFolder, promptFor, readConverted, run, siteState, sittingOf, uploadPaper,
} from "../scripts/importPapers.js";

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const FOUND = { exam: "SSC CGL 2024", date: "2024-09-12", shift: 1 };

const question = (number, sectionName, over = {}) => ({
  number, section: sectionName, questionText: `Is "x, y" = ${number}?\nI. Yes`, options: ["1", "2", "3", "4"],
  correctAnswer: "B", explanation: "Because, 2.", figure: false, review: "", ...over,
});
const samplePaper = (over = {}) => ({
  paperKey: "ssc-cgl-2024-tier-i-2024-09-12-shift-1",
  series: "SSC CGL",
  title: "SSC CGL 2024 Tier-I (12 Sept 2024, Shift 1) – Previous Year Paper",
  paperType: "previous_year",
  examDate: "2024-09-12",
  sections: [
    { name: "Reasoning", questions: 2, marks: 4, minutes: 15 },
    { name: "English", questions: 1, marks: 2, minutes: 15 },
  ],
  questions: [question(1, "Reasoning"), question(2, "Reasoning", { figure: true, options: ["", "", "", ""] }), question(3, "English")],
  ...over,
});

let tmp;
beforeEach(() => { tmp = fs.mkdtempSync(path.join(os.tmpdir(), "papers-")); });
afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

describe("paper details", () => {
  it("names papers from the shift printed in the PDF", () => {
    const meta = metaFor(FOUND, "Tier I/SSC_CGL_2025.pdf");
    expect(meta).toMatchObject({
      paperKey: "ssc-cgl-2024-tier-i-2024-09-12-shift-1", series: "SSC CGL", examDate: "2024-09-12",
      title: "SSC CGL 2024 Tier-I (12 Sept 2024, Shift 1) – Previous Year Paper",
    });
    expect(meta.sections.map((s) => s.questions)).toEqual([25, 25, 25, 25]);
    expect(metaFor(FOUND, "Tier II/x.pdf")).toMatchObject({ paperKey: "ssc-cgl-2024-tier-ii-2024-09-12-shift-1", sections: null });
  });

  it("fills the prompt completely", () => {
    const text = promptFor(metaFor(FOUND, "Tier I/x.pdf"));
    expect(text).toContain('"examDate": "2024-09-12"');
    expect(text).not.toMatch(/\{\{|placeholders/);
    expect(promptFor(metaFor(FOUND, "Tier II/x.pdf"))).toContain("placeholders");
  });

  it("reads Drive folder pages", () => {
    const html =
      '<a href="https://drive.google.com/drive/folders/F_1"><div class="flip-entry-title">PYQ&#39;s</div></a>' +
      '<a href="https://drive.google.com/file/d/A-2/view?usp=drive_web"><div class="flip-entry-title">A &amp; B.pdf</div></a>';
    expect(parseDriveFolder(html)).toEqual([
      { id: "F_1", name: "PYQ's", folder: true }, { id: "A-2", name: "A & B.pdf", folder: false },
    ]);
  });

  it("rejects unknown commands and options", () => {
    expect(parseArgs(["upload", "k", "--publish"])).toMatchObject({ keys: ["k"], publish: true, dryRun: false });
    expect(() => parseArgs(["upload", "--force"])).toThrow("Unknown option");
    expect(() => parseArgs([])).toThrow("Use one of");
  });
});

describe("checking converted papers", () => {
  it("accepts a good paper", () => {
    expect(checkPaper(samplePaper(), { 1: "B", 2: "B", 3: "B" })).toEqual({ errors: [], reviews: [] });
  });

  it("finds what would go wrong", () => {
    const bad = (over) => checkPaper(samplePaper({ questions: [question(1, "Reasoning", over), ...samplePaper().questions.slice(1)] })).errors.join();
    expect(checkPaper(samplePaper(), { 3: "D" }).errors).toEqual(["Q3: answer is B but the PDF's answer key says D"]);
    expect(checkPaper(samplePaper({ questions: samplePaper().questions.slice(1) })).errors).toEqual(["Reasoning: 1 questions instead of 2"]);
    expect(bad({ number: 3 })).toContain("Q3 appears twice");
    expect(bad({ correctAnswer: "E" })).toContain("correctAnswer");
    expect(bad({ correctAnswer: "" })).toContain("correctAnswer");
    expect(bad({ options: ["1", "", "3", "4"] })).toContain("empty");
    expect(bad({ questionText: "\\frac{1}{2}" })).toContain("LaTeX");
    expect(bad({ explanation: "See www.example.com" })).toContain("publisher or website");
    expect(checkPaper(samplePaper({ questions: samplePaper().questions.map((q) => ({ ...q, review: "blurred" })) })).reviews).toHaveLength(3);
  });

  it("joins parts, accepts code fences and catches misnamed files", () => {
    const p = samplePaper();
    const save = (name, data) => fs.writeFileSync(path.join(tmp, name), data);
    save(`${p.paperKey}.part1.json`, "```json\n" + JSON.stringify({ ...p, questions: p.questions.slice(0, 2) }) + "\n```");
    save(`${p.paperKey}.part2.json`, JSON.stringify({ paperKey: p.paperKey, questions: p.questions.slice(2) }));
    save("wrong.json", JSON.stringify(p));
    const got = readConverted(tmp);
    expect(got.get(p.paperKey).paper).toEqual(p);
    expect(got.get("wrong").error).toContain("file name must be the paperKey");
  });
});

describe("recognising papers already on the site", () => {
  const on = (over) => ({ _id: "t", testSeries: "s", isActive: true, totalQuestions: 100, ...over });
  const paper = metaFor({ ...FOUND, date: "2024-09-09" }, "Tier I/x.pdf");

  it("matches the sitting even under another title, but not short practice tests", () => {
    const byHand = on({ title: "SSC CGL 2024 Tier-I (09 Sept 2024, Shift 1)", examDate: "2024-09-09T00:00:00.000Z" });
    expect(siteState(paper, [byHand], "s").state).toBe("other");
    expect(siteState(paper, [{ ...byHand, totalQuestions: 24 }], "s").state).toBe("new");
    expect(siteState(paper, [{ ...byHand, testSeries: "another" }], "s").state).toBe("new");
    expect(siteState(paper, [{ ...byHand, title: "CGL (Shift 2)" }], "s").state).toBe("new");
  });

  it("knows its own uploads by title", () => {
    expect(siteState(paper, [on({ title: paper.title })], "s").state).toBe("done");
    expect(siteState(paper, [on({ title: paper.title, totalQuestions: 60 })], "s").state).toBe("partial");
    expect(siteState(paper, [on({ title: paper.title, isActive: false })], "s").state).toBe("archived");
  });

  it("reads the date from the title when the test has none", () => {
    expect(sittingOf({ title: "IBPS Clerk Prelims 31 Aug 2024 (Shift 2)" })).toBe("2024-08-31/2");
    expect(sittingOf({ title: "Mock 1" })).toBeNull();
  });
});

describe("uploading", () => {
  let server, url, api, series;
  const uploads = [];
  beforeAll(async () => {
    await connectTestDb();
    server = app.listen(0);
    url = `http://127.0.0.1:${server.address().port}/api`;
  });
  afterAll(async () => {
    await new Promise((done) => server.close(done));
    await disconnectTestDb();
    for (const u of uploads) fs.rmSync(path.join(process.cwd(), u), { force: true });
  });
  beforeEach(async () => {
    await clearTestDb();
    await User.create({ email: "admin@example.com", password: "Passw0rd!", role: "admin" });
    const cat = await Category.create({ name: "SSC" });
    series = await TestSeries.create({ name: "SSC CGL", category: cat._id, isPublished: true });
    api = apiClient(url);
    await api.login("admin@example.com", "Passw0rd!");
  });

  it("creates a draft, reports missing pictures, then adds only what is missing", async () => {
    const paper = samplePaper();
    const first = await uploadPaper(api, paper, { seriesId: String(series._id) });
    expect(first).toMatchObject({ added: 2, noImage: [2] });
    let test = await Test.findById(first.test._id).lean();
    expect(test).toMatchObject({ totalQuestions: 2, isPublished: false, paperType: "previous_year", duration: 30 });
    expect(siteState(paper, [test], String(series._id)).state).toBe("partial");

    const png = path.join(tmp, "q2.png");
    fs.writeFileSync(png, PNG);
    const second = await uploadPaper(api, paper, { seriesId: String(series._id), test: first.test, imageOf: () => png });
    expect(second).toMatchObject({ added: 1, noImage: [] });

    test = await Test.findById(first.test._id).lean();
    expect(test).toMatchObject({ totalQuestions: 3, totalMarks: 6 });
    const qs = await Question.find({ test: test._id }).sort({ order: 1 }).lean();
    uploads.push(...qs.map((q) => q.image).filter(Boolean));
    expect(qs.map((q) => [q.order, q.correctAnswer, q.marks])).toEqual([[1, 1, 2], [2, 1, 2], [3, 1, 2]]);
    expect(qs[0].questionText).toBe('Is "x, y" = 1?\nI. Yes');
    expect(qs[0].options).toHaveLength(4);
    expect(qs[1].image).toMatch(/^\/uploads\//);
    expect(qs[1].options[2].text).toBe("Figure (c)");
    expect(siteState(paper, [test], String(series._id)).state).toBe("done");
  });

  it("the upload command skips finished papers and publishes only on request, once reviewed", async () => {
    const env = { TESTOPY_API_URL: url, TESTOPY_ADMIN_EMAIL: "admin@example.com", TESTOPY_ADMIN_PASSWORD: "Passw0rd!" };
    const before = { ...process.env };
    Object.assign(process.env, env);
    const lines = [];
    const log = console.log;
    console.log = (l) => lines.push(l);
    try {
      const paper = samplePaper({ questions: samplePaper().questions.map((q) => ({ ...q, figure: false, options: ["1", "2", "3", "4"] })) });
      const save = (p) => fs.writeFileSync(path.join(tmp, "json", `${p.paperKey}.json`), JSON.stringify(p));
      fs.mkdirSync(path.join(tmp, "json"));
      save({ ...paper, questions: [{ ...paper.questions[0], review: "check" }, ...paper.questions.slice(1)] });

      await run(["upload", "--dry-run"], tmp);
      expect(await Test.countDocuments()).toBe(0);
      await run(["upload", "--publish"], tmp);
      expect(await Test.findOne().lean()).toMatchObject({ totalQuestions: 3, isPublished: false });
      expect(lines.join("\n")).toContain("not published: 1 question(s) to review");

      await run(["upload"], tmp);
      expect(lines.at(-1)).toContain("skipped, already uploaded");
      expect(await Question.countDocuments()).toBe(3);

      save(paper);
      await run(["upload", "--publish"], tmp);
      expect((await Test.findOne().lean()).isPublished).toBe(true);
      expect(await Test.countDocuments()).toBe(1);
    } finally {
      console.log = log;
      for (const k of Object.keys(env)) k in before ? (process.env[k] = before[k]) : delete process.env[k];
    }
  });
});
