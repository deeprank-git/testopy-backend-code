// scripts/uploadPapers.js
//
// Creates tests from the paper files made by `importPapers.js check`. Meant to
// be run from the admin panel (Scripts → Upload exam papers), on the server.
//
//   node scripts/uploadPapers.js <folder with .json files> [--dry-run] [--publish]
//
// Papers already on the site are skipped (papers/rules.js, siteState). An
// interrupted upload is completed: only its missing questions are added.
// Existing questions are never changed. New tests are drafts unless --publish.

import path from "path";
import { fileURLToPath, pathToFileURL } from "url";
import dotenv from "dotenv";
import mongoose from "mongoose";
import Question from "../models/Question.js";
import Test from "../models/Test.js";
import TestSeries from "../models/TestSeries.js";
import { recalcTestTotals } from "../controllers/questionController.js";
import { nextOrder } from "../utils/displayOrder.js";
import { LETTERS, checkPaper, findSeriesId, isText, picturesOf, readConverted, siteState } from "./papers/rules.js";
import { removeOldUpload, saveUpload, serverUploadDir } from "./uploadFiles.js";

const PNG_START = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** The pictures by name: "4" for question 4, "4a" for its option (a). */
function pictures(paper) {
  const out = new Map();
  const bad = [];
  for (const q of paper.questions.filter((x) => x.figure)) {
    const read = (name) => Buffer.from(String(paper.images?.[name] ?? ""), "base64");
    const names = picturesOf(q, (name) => read(name).subarray(0, 8).equals(PNG_START));
    if (names) for (const name of names) out.set(name, read(name));
    else bad.push(q.number);
  }
  if (bad.length) {
    throw new Error(`no picture for Q${bad.join(", Q")}. Choose the file from papers/ready, not papers/json`);
  }
  return out;
}

async function createTest(paper, seriesId) {
  const test = await Test.create({
    title: paper.title,
    testSeries: seriesId,
    paperType: paper.paperType,
    ...(paper.examDate && { examDate: paper.examDate }),
    sections: paper.sections.map((s) => ({
      name: s.name, no_of_questions: s.questions, no_of_marks: s.marks, duration: s.minutes,
    })),
    duration: paper.sections.reduce((sum, s) => sum + s.minutes, 0),
    order: await nextOrder(Test, { testSeries: seriesId }),
  });
  await TestSeries.updateOne({ _id: seriesId }, { $inc: { totalTests: 1 } });
  return test.toObject();
}

/** Adds the questions the test doesn't have yet. Returns how many. */
async function addQuestions(test, paper, images, uploadDir) {
  const have = new Set(await Question.distinct("order", { test: test._id }));
  // Our questions are numbered from 1 like the paper; the admin panel numbers from 0.
  if (have.has(0)) throw new Error("its questions on the site were added by hand; finish it on the Exams page");
  const saved = [];
  const save = (name, field) => {
    if (!images.has(name)) return "";
    saved.push(saveUpload(images.get(name), uploadDir, "question_images", field, test._id, ".png"));
    return saved.at(-1);
  };
  try {
    const docs = paper.questions.filter((q) => !have.has(q.number)).map((q) => {
      const { questions, marks } = paper.sections.find((s) => s.name === q.section);
      const section = test.sections.find((s) => s.name === q.section);
      if (!section) throw new Error(`the test on the site has no section "${q.section}"`);
      const image = save(`${q.number}`, "questionImage");
      return {
        test: test._id,
        section: section._id,
        questionText: q.questionText.trim(),
        image,
        options: q.options.map((o, i) => {
          if (isText(o)) return { text: o.trim() };
          const letter = LETTERS[i].toLowerCase();
          const picture = save(`${q.number}${letter}`, `optionImage${i}`);
          // Without its own picture, the option is in the question's one.
          return picture ? { text: "", image: picture } : { text: `Figure (${letter})` };
        }),
        correctAnswer: LETTERS.indexOf(q.correctAnswer),
        explanation: String(q.explanation ?? "").trim(),
        marks: marks / questions,
        order: q.number,
      };
    });
    await Question.insertMany(docs);
    return docs.length;
  } catch (err) {
    // Keep the pictures of any question that did get saved.
    const kept = { test: test._id };
    const used = new Set([...(await Question.distinct("image", kept)), ...(await Question.distinct("options.image", kept))]);
    for (const url of saved) if (!used.has(url)) removeOldUpload(url, uploadDir);
    throw err;
  } finally {
    await recalcTestTotals(test._id);
  }
}

export async function uploadPapers(dir, { uploadDir, publish = false, dryRun = false, log = console.log } = {}) {
  const stats = { created: 0, completed: 0, skipped: 0, published: 0, failed: 0 };
  const series = await TestSeries.find({ isActive: true }).select("name isActive").lean();
  const converted = readConverted(dir);
  if (!converted.size) throw new Error("No .json files found.");

  for (const [key, { paper, error }] of converted) {
    const say = (what) => log(`${key}: ${what}`);
    try {
      if (error) throw new Error(error);
      const { errors, reviews } = checkPaper(paper, paper.answerKey);
      if (errors.length) throw new Error(`${errors.length} problem(s)\n  x ${errors.slice(0, 10).join("\n  x ")}`);
      const seriesId = findSeriesId(series, paper.series);
      if (!seriesId) throw new Error(`no single active exam called "${paper.series}" on the site`);

      const tests = await Test.find().select("title examDate testSeries isActive isPublished totalQuestions sections").lean();
      let { state, test } = siteState(paper, tests, seriesId);
      if (state === "other" || state === "archived" || (state === "done" && (!publish || test.isPublished))) {
        stats.skipped++;
        say(`skipped, ${state === "archived" ? "it was archived on the site" : `already on the site${state === "other" ? ` as "${test.title}"` : ""}`}`);
        continue;
      }
      if (state !== "done") {
        const images = pictures(paper);
        const isNew = state === "new";
        if (!dryRun) {
          if (isNew) test = await createTest(paper, seriesId);
          const added = await addQuestions(test, paper, images, uploadDir);
          say(`${added} questions added to "${paper.title}"`);
        } else say(`would ${isNew ? "create" : "complete"} "${paper.title}" (${paper.questions.length} questions, ${images.size} pictures)`);
        stats[isNew ? "created" : "completed"]++;
      }
      if (!publish) continue;
      if (reviews.length) {
        say(`kept as a draft, ${reviews.length} question(s) to review:\n  ? ${reviews.join("\n  ? ")}`);
        continue;
      }
      if (!dryRun) await Test.updateOne({ _id: test._id }, { $set: { isPublished: true } });
      stats.published++;
      say(dryRun ? "would be published" : "published");
    } catch (err) {
      stats.failed++;
      say(`FAILED, ${err.message}`);
    }
  }
  return stats;
}

function parseArgs(argv) {
  const opts = { dir: null, dryRun: false, publish: false };
  for (const a of argv) {
    if (a === "--dry-run") opts.dryRun = true;
    else if (a === "--publish") opts.publish = true;
    else if (a.startsWith("--") || opts.dir) throw new Error(`Unknown option: ${a}`);
    else opts.dir = a;
  }
  if (!opts.dir) throw new Error("Give the folder with the paper files.");
  return opts;
}

async function main() {
  const { dir, ...opts } = parseArgs(process.argv.slice(2));
  const backendRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
  const uploadDir = serverUploadDir(backendRoot);
  dotenv.config({ path: path.join(backendRoot, ".env"), quiet: true });
  if (!process.env.mongoDB_URL) throw new Error("mongoDB_URL is not set (.env).");
  const { default: connectDB } = await import("../db.js");
  await connectDB();
  try {
    const s = await uploadPapers(dir, { ...opts, uploadDir });
    console.log(
      `\nExam papers${opts.dryRun ? " (dry run: nothing saved)" : ""}: ${s.created} created, ${s.completed} completed, ` +
        `${s.skipped} skipped, ${s.published} published, ${s.failed} failed.`
    );
    if (s.failed) process.exitCode = 1;
  } finally {
    await mongoose.disconnect();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error("Upload failed:", err.message);
    process.exit(1);
  });
}
