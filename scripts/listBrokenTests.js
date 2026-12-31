// scripts/listBrokenTests.js
//
// Lists the tests students can't see because of their exam (test series): it
// no longer exists, is a draft or archived, or its category is archived. Also
// counts the mock tests and previous year papers students can see. Only reads
// the database; it never changes anything.
//
//   node scripts/listBrokenTests.js

import path from "path";
import { fileURLToPath, pathToFileURL } from "url";
import dotenv from "dotenv";
import mongoose from "mongoose";
import Category from "../models/Category.js";
import Test from "../models/Test.js";
import TestSeries from "../models/TestSeries.js";

const words = (s) => ` ${String(s ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()} `;

/** The live exam whose whole name is in the test's title; the longest name wins. */
function likelyExam(title, liveSeries) {
  const inTitle = liveSeries.filter((s) => words(s.name).trim() && words(title).includes(words(s.name)));
  return inTitle.sort((a, b) => words(b.name).length - words(a.name).length)[0]?.name ?? null;
}

/**
 * { missing: [{ id, title, seriesId, published, likelyExam }],
 *   hidden:  [{ id, title, exam, reason }],
 *   counts:  { mock, previous_year }, each { visible, draft, archived, examNotLive } }
 */
export async function findBrokenTests() {
  const [tests, series, categories] = await Promise.all([
    Test.find().select("title testSeries paperType isPublished isActive").sort({ title: 1 })
      .collation({ locale: "en", numericOrdering: true }).lean(),
    TestSeries.find().select("name category isPublished isActive").lean(),
    Category.find().select("isActive").lean(),
  ]);
  const activeCategories = new Set(categories.filter((c) => c.isActive).map((c) => String(c._id)));
  const seriesById = new Map(series.map((s) => [String(s._id), s]));
  const whyHidden = (s) => {
    if (!s.isActive) return "exam is archived";
    if (!s.isPublished) return "exam is a draft";
    return activeCategories.has(String(s.category)) ? null : "category is archived or missing";
  };
  const liveSeries = series.filter((s) => !whyHidden(s));

  const none = () => ({ visible: 0, draft: 0, archived: 0, examNotLive: 0 });
  const result = { missing: [], hidden: [], counts: { mock: none(), previous_year: none() } };
  for (const t of tests) {
    const exam = seriesById.get(String(t.testSeries));
    const reason = exam ? whyHidden(exam) : "exam no longer exists";
    const state = !t.isActive ? "archived" : !t.isPublished ? "draft" : reason ? "examNotLive" : "visible";
    result.counts[t.paperType === "previous_year" ? "previous_year" : "mock"][state]++;
    if (!t.isActive) continue; // already archived: nothing to fix
    const id = String(t._id);
    if (!exam) {
      result.missing.push({
        id, title: t.title, seriesId: String(t.testSeries ?? "none"), published: t.isPublished,
        likelyExam: likelyExam(t.title, liveSeries),
      });
    } else if (reason) {
      result.hidden.push({ id, title: t.title, exam: exam.name, reason });
    }
  }
  return result;
}

export function report({ missing, hidden, counts }) {
  const lines = [];
  for (const [label, c] of [["Mock tests", counts.mock], ["Previous year papers", counts.previous_year]]) {
    lines.push(
      `${label}: ${c.visible} visible to students, ${c.draft} draft(s), ${c.archived} archived, ` +
        `${c.examNotLive} published but hidden because of their exam`
    );
  }
  lines.push("", `Tests whose exam no longer exists: ${missing.length}`);
  for (const t of missing) {
    lines.push(`  ${t.title}  [${t.id}]${t.published ? "" : " (draft)"}`);
    lines.push(`      old exam ${t.seriesId}; ${t.likelyExam ? `probably belongs to "${t.likelyExam}"` : "no live exam matches its title"}`);
  }
  lines.push("", `Tests whose exam isn't live: ${hidden.length}`);
  for (const t of hidden) lines.push(`  ${t.title}  [${t.id}]: ${t.reason} (${t.exam})`);
  lines.push("", "Nothing was changed.");
  return lines.join("\n");
}

async function main() {
  if (process.argv.length > 2) throw new Error("This script takes no options.");
  const backendRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
  dotenv.config({ path: path.join(backendRoot, ".env"), quiet: true });
  if (!process.env.mongoDB_URL) throw new Error("mongoDB_URL is not set (.env).");
  // Connecting normally also creates missing collections and indexes.
  mongoose.set("autoCreate", false);
  mongoose.set("autoIndex", false);
  const { default: connectDB } = await import("../db.js");
  await connectDB();
  try {
    console.log(report(await findBrokenTests()));
  } finally {
    await mongoose.disconnect();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error("Listing broken tests failed:", err.message);
    process.exit(1);
  });
}
