import fs from "fs";
import os from "os";
import path from "path";
import { connectTestDb, disconnectTestDb, clearTestDb } from "./testDb.js";
import Category from "../models/Category.js";
import TestSeries from "../models/TestSeries.js";
import Test from "../models/Test.js";
import Question from "../models/Question.js";
import { metaFor, parseArgs, parseDriveFolder, promptFor, run, unwantedBook } from "../scripts/importPapers.js";
import { checkPaper, readConverted, siteState, sittingOf } from "../scripts/papers/rules.js";
import { uploadPapers } from "../scripts/uploadPapers.js";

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

  it("recognises a book we can't use by its contents, not its file name", () => {
    expect(unwantedBook("EnglishLanguage·SSCCGLTier-I2026—EnglishMedium|ApnaTest")).toMatch("ApnaTest");
    expect(unwantedBook("SSCCGL2024Tier-ISolvedPapers")).toBeNull();
  });

  it("rejects unknown commands and options", () => {
    expect(parseArgs(["check", "k"])).toMatchObject({ command: "check", keys: ["k"] });
    expect(() => parseArgs(["check", "--force"])).toThrow("Unknown option");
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
    expect(bad({ explanation: "From the Pinnacle app" })).toContain("publisher or website");
    // A vocabulary question may have the plain word as an option.
    expect(bad({ options: ["Core", "Bottom", "Corner", "Pinnacle"] })).toBe("");
    expect(checkPaper(samplePaper({ questions: samplePaper().questions.map((q) => ({ ...q, review: "blurred" })) })).reviews).toHaveLength(3);
  });

  it("lets an answer differ from the printed key only with a reason", () => {
    const paper = samplePaper({ questions: samplePaper().questions.map((q) => (q.number === 3 ? { ...q, keyCorrection: "It was 1947." } : q)) });
    expect(checkPaper(paper, { 3: "D" })).toEqual({ errors: [], reviews: [] });
    expect(checkPaper(paper, { 3: "B" }).errors).toEqual(["Q3: has a keyCorrection, but its answer is the printed one"]);
  });

  it("packs a corrected paper without the wrong key", async () => {
    const paper = samplePaper({ questions: [question(1, "Reasoning", { keyCorrection: "The key is wrong." }), question(2, "Reasoning"), question(3, "English")] });
    const answerKey = { 1: "C", 2: "B", 3: "B" };
    fs.mkdirSync(path.join(tmp, "json"));
    fs.writeFileSync(path.join(tmp, "json", `${paper.paperKey}.json`), JSON.stringify(paper));
    const { questions, ...meta } = paper;
    fs.writeFileSync(path.join(tmp, "tracker.json"), JSON.stringify({ sources: {}, papers: { [paper.paperKey]: { source: "s", meta, answerKey } } }));
    const { log } = console;
    const lines = [];
    console.log = (l) => lines.push(l);
    try {
      await run(["check"], tmp);
    } finally {
      console.log = log;
    }
    expect(lines.join("\n")).toContain("Q1: answer corrected from C to B: The key is wrong.");
    expect(readConverted(path.join(tmp, "ready")).get(paper.paperKey).paper.answerKey).toEqual({ 2: "B", 3: "B" });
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

describe("check, then upload", () => {
  let series;
  let lines;
  const log = (l) => lines.push(l);
  const uploads = () => path.join(tmp, "uploads");
  const ready = () => path.join(tmp, "ready");
  const upload = (opts) => uploadPapers(ready(), { uploadDir: uploads(), log, ...opts });
  const savedPictures = () => {
    const dir = path.join(uploads(), "question_images");
    return fs.existsSync(dir) ? fs.readdirSync(dir) : [];
  };

  // Converts, adds the figure and packs, like a person would.
  const prepare = async (paper) => {
    const images = path.join(tmp, "images", paper.paperKey);
    fs.mkdirSync(images, { recursive: true });
    fs.mkdirSync(path.join(tmp, "json"), { recursive: true });
    fs.writeFileSync(path.join(images, "q2.png"), PNG);
    fs.writeFileSync(path.join(tmp, "json", `${paper.paperKey}.json`), JSON.stringify(paper));
    const { log: original } = console;
    console.log = log;
    try {
      await run(["check"], tmp);
    } finally {
      console.log = original;
      process.exitCode = undefined;
    }
  };

  beforeAll(connectTestDb);
  afterAll(disconnectTestDb);
  beforeEach(async () => {
    await clearTestDb();
    lines = [];
    const cat = await Category.create({ name: "SSC" });
    series = await TestSeries.create({ name: "SSC CGL", category: cat._id, isPublished: true });
  });

  it("creates a draft with its questions and figures, once", async () => {
    const paper = samplePaper();
    await prepare(paper);
    expect(await upload({ dryRun: true })).toMatchObject({ created: 1, failed: 0 });
    expect(await Test.countDocuments()).toBe(0);

    expect(await upload()).toMatchObject({ created: 1, published: 0, failed: 0 });
    expect(await upload()).toMatchObject({ created: 0, skipped: 1 });
    const test = await Test.findOne().lean();
    expect(test).toMatchObject({ title: paper.title, totalQuestions: 3, totalMarks: 6, isPublished: false, duration: 30, paperType: "previous_year" });
    expect((await TestSeries.findById(series._id).lean()).totalTests).toBe(1);

    const qs = await Question.find().sort({ order: 1 }).lean();
    expect(qs.map((q) => [q.order, q.correctAnswer, q.marks])).toEqual([[1, 1, 2], [2, 1, 2], [3, 1, 2]]);
    expect(qs[0].questionText).toBe('Is "x, y" = 1?\nI. Yes');
    expect(qs[1].options[2].text).toBe("Figure (c)");
    expect(fs.readFileSync(path.join(uploads(), qs[1].image.slice("/uploads/".length))).equals(PNG)).toBe(true);
    expect(savedPictures()).toHaveLength(1);
  });

  it("gives picture options their own pictures", async () => {
    const paper = samplePaper();
    await prepare(paper); // makes the folder
    const dir = path.join(tmp, "images", paper.paperKey);
    for (const l of "abc") fs.writeFileSync(path.join(dir, `q2${l}.png`), PNG);
    await prepare(paper);
    expect(fs.readdirSync(ready())).toHaveLength(0); // (d) is missing
    expect(lines.join("\n")).toContain("no picture for Q2");

    fs.writeFileSync(path.join(dir, "q2d.png"), PNG);
    await prepare(paper);
    expect(await upload()).toMatchObject({ created: 1, failed: 0 });
    const q = await Question.findOne({ order: 2 }).lean();
    const urls = [q.image, ...q.options.map((o) => o.image)];
    expect(q.options.map((o) => o.text)).toEqual(["", "", "", ""]);
    expect(new Set(urls).size).toBe(5);
    for (const url of urls) expect(fs.existsSync(path.join(uploads(), url.slice("/uploads/".length)))).toBe(true);
    expect(savedPictures()).toHaveLength(5);
  });

  it("completes an interrupted upload with only the missing questions", async () => {
    await prepare(samplePaper());
    await upload();
    const kept = await Question.findOne({ order: 1 }).lean();
    await Question.deleteMany({ order: { $ne: 1 } });
    await Test.updateOne({}, { totalQuestions: 1 });
    expect(await upload()).toMatchObject({ created: 0, completed: 1 });
    expect(await Question.countDocuments()).toBe(3);
    expect(await Question.findOne({ order: 1 }).lean()).toEqual(kept);
    expect(await Test.countDocuments()).toBe(1);
  });

  it("publishes on request, but not while questions are marked for review", async () => {
    const paper = samplePaper();
    await prepare({ ...paper, questions: [{ ...paper.questions[0], review: "blurred" }, ...paper.questions.slice(1)] });
    expect(await upload({ publish: true })).toMatchObject({ created: 1, published: 0 });
    expect(lines.join("\n")).toContain("Q1: blurred");
    await prepare(paper);
    expect(await upload({ publish: true })).toMatchObject({ created: 0, published: 1 });
    expect((await Test.findOne().lean()).isPublished).toBe(true);
  });

  it("refuses bad papers without saving anything, and carries on with the rest", async () => {
    const paper = samplePaper();
    await prepare(paper);
    const save = (key, over) => fs.writeFileSync(path.join(ready(), `${key}.json`), JSON.stringify({ ...paper, paperKey: key, title: key, ...over }));
    save("a-no-pictures", {});
    save("b-wrong-answer", { answerKey: { 1: "D" } });
    save("c-unknown-exam", { series: "Nope", images: { 2: PNG.toString("base64") } });
    fs.writeFileSync(path.join(ready(), "d-broken.json"), "{");
    expect(await upload()).toMatchObject({ created: 1, failed: 4 });
    expect(await Test.countDocuments()).toBe(1);
    expect(savedPictures()).toHaveLength(1);
    expect(lines.join("\n")).toMatch(/no picture for Q2[\s\S]*answer key says D[\s\S]*called "Nope"/);
  });

  it("removes the packed file when the paper stops being valid", async () => {
    const paper = samplePaper();
    await prepare(paper);
    expect(fs.readdirSync(ready())).toHaveLength(1);
    await prepare({ ...paper, questions: paper.questions.slice(1) });
    expect(fs.readdirSync(ready())).toHaveLength(0);
  });
});
