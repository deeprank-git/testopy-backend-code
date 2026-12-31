// scripts/papers/rules.js
//
// What a converted exam paper must look like, and how to tell whether it's
// already on the site. Shared by importPapers.js (on your computer) and
// uploadPapers.js (on the server).

import fs from "fs";
import path from "path";
import { slugify } from "../../utils/slugify.js";

export const LETTERS = "ABCDE";
export const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sept", "Oct", "Nov", "Dec"];

export const parseJson = (text) => JSON.parse(text.replace(/^\uFEFF/, "").trim().replace(/^```\w*\s*|\s*```$/g, ""));

/** Reads json/: key -> { paper } or { error }. `<key>.partN.json` files are joined. */
export function readConverted(dir) {
  const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith(".json")) : [];
  files.sort(new Intl.Collator("en", { numeric: true }).compare);
  const out = new Map();
  for (const file of files) {
    const key = file.replace(/(\.part\d+)?\.json$/, "");
    const entry = out.get(key) ?? { paper: { questions: [] } };
    out.set(key, entry);
    try {
      const { questions, ...meta } = parseJson(fs.readFileSync(path.join(dir, file), "utf8"));
      if (!Array.isArray(questions)) throw new Error("it has no questions list");
      if (meta.paperKey !== key) throw new Error(`it is for "${meta.paperKey}"; the file name must be the paperKey`);
      entry.paper = { ...entry.paper, ...meta, questions: [...entry.paper.questions, ...questions] };
    } catch (err) {
      entry.error = `${file}: ${err.message}`;
    }
  }
  return out;
}

export const isText = (v) => typeof v === "string" && v.trim() !== "";

/** The options of a question that are pictures, not text: "abcd", or "" if none. */
export const pictureOptions = (q) =>
  q.options.map((o, i) => (isText(o) ? "" : LETTERS[i].toLowerCase())).join("");

/**
 * The names ("4", "4a", "4b"…) of a figure question's pictures, given which
 * ones exist. Null if it has too few: it needs its own picture, one for each
 * picture option, or both.
 */
export function picturesOf(q, exists) {
  const own = exists(`${q.number}`) ? [`${q.number}`] : [];
  const options = [...pictureOptions(q)].map((l) => `${q.number}${l}`);
  const found = options.filter(exists);
  if (found.length ? found.length < options.length : !own.length) return null;
  return [...own, ...found];
}

/** Problems with a converted paper. `errors` block the upload, `reviews` block publishing. */
export function checkPaper(paper, answerKey = {}) {
  const errors = [];
  const reviews = [];
  if (!isText(paper.series)) errors.push("series is missing");
  if (!isText(paper.title)) errors.push("title is missing");
  if (!["mock", "previous_year"].includes(paper.paperType)) errors.push('paperType must be "mock" or "previous_year"');
  if (paper.examDate && Number.isNaN(Date.parse(paper.examDate))) errors.push("examDate must be YYYY-MM-DD");
  if (paper.paperType === "previous_year" && !paper.examDate) errors.push("examDate is missing");
  const sections = Array.isArray(paper.sections) ? paper.sections : [];
  if (!sections.length) errors.push("sections are missing");
  for (const s of sections) {
    if (!isText(s.name) || ![s.questions, s.marks, s.minutes].every((n) => Number(n) > 0)) {
      errors.push(`section "${s.name}" needs a name, questions, marks and minutes`);
    }
    const got = paper.questions.filter((q) => q.section === s.name).length;
    if (got !== s.questions) errors.push(`${s.name}: ${got} questions instead of ${s.questions}`);
  }

  const seen = new Set();
  for (const q of paper.questions) {
    const at = `Q${q.number}`;
    const options = Array.isArray(q.options) ? q.options : [];
    const answer = isText(q.correctAnswer) && q.correctAnswer.length === 1 ? LETTERS.indexOf(q.correctAnswer) : -1;
    if (!Number.isInteger(q.number) || q.number < 1) errors.push(`${at}: number must be a whole number`);
    if (seen.has(q.number)) errors.push(`${at} appears twice`);
    seen.add(q.number);
    if (!sections.some((s) => s.name === q.section)) errors.push(`${at}: unknown section "${q.section}"`);
    if (!isText(q.questionText)) errors.push(`${at}: no question text`);
    if (options.length !== 4 && options.length !== 5) errors.push(`${at}: has ${options.length} options instead of 4 or 5`);
    if (!q.figure && !options.every(isText)) errors.push(`${at}: an option is empty`);
    if (answer < 0 || answer >= options.length) errors.push(`${at}: correctAnswer must be a letter of one of its options`);
    const printed = answerKey[q.number];
    // `keyCorrection` says why the printed key is wrong; only then may the answer differ from it.
    if (printed && printed !== q.correctAnswer && !isText(q.keyCorrection)) {
      errors.push(`${at}: answer is ${q.correctAnswer} but the PDF's answer key says ${printed}`);
    }
    if (printed && printed === q.correctAnswer && isText(q.keyCorrection)) {
      errors.push(`${at}: has a keyCorrection, but its answer is the printed one`);
    }
    const all = [q.questionText, q.explanation, ...options].join(" ");
    if (/\\[a-z]{2,}|<\/?(sup|sub|b|i|u|br)\b/i.test(all)) errors.push(`${at}: contains LaTeX or HTML, which the site shows as raw code`);
    // "Pinnacle" alone is an ordinary word, e.g. the synonym of "apex".
    const named = [q.questionText, q.explanation, ...options.filter((o) => !/^\s*pinnacle\s*$/i.test(o))].join(" ");
    if (/pinnacle|apnatest|testbook|https?:|www\./i.test(named)) errors.push(`${at}: mentions a publisher or website`);
    const filled = options.filter(isText).map((o) => o.trim());
    if (new Set(filled).size !== filled.length) reviews.push(`${at}: two options are the same`);
    if (isText(q.review)) reviews.push(`${at}: ${q.review.trim()}`);
  }
  return { errors, reviews };
}

/** The exam day and shift of a test on the site, from its fields or title. */
export function sittingOf({ title = "", examDate }) {
  const shift = title.match(/shift\s*[-–]?\s*(\d)/i)?.[1];
  const m = title.match(/(\d{1,2})\s+([a-z]{3})[a-z]*\.?,?\s+(20\d\d)/i);
  const month = m ? MONTHS.findIndex((x) => x.slice(0, 3).toLowerCase() === m[2].toLowerCase()) + 1 : 0;
  const date = examDate
    ? new Date(examDate).toISOString().slice(0, 10)
    : month
      ? `${m[3]}-${String(month).padStart(2, "0")}-${m[1].padStart(2, "0")}`
      : null;
  return date && shift ? `${date}/${shift}` : null;
}

/**
 * Where a paper stands on the site:
 *   new      not there
 *   partial  our own unfinished upload (test = it)
 *   done     our own finished upload
 *   other    the same sitting under another title
 *   archived an admin archived it: left alone
 */
export function siteState(paper, tests, seriesId) {
  const total = (paper.sections ?? []).reduce((n, s) => n + s.questions, 0);
  const slug = slugify(paper.title ?? "");
  const own = slug && tests.find((t) => slugify(t.title) === slug);
  if (own) {
    if (!own.isActive) return { state: "archived", test: own };
    return { state: own.totalQuestions >= (total || 1) ? "done" : "partial", test: own };
  }
  const sitting = sittingOf(paper);
  // Short practice tests also carry real exam dates, so the size must match too.
  const other = sitting && tests.find(
    (t) => String(t.testSeries?._id ?? t.testSeries) === seriesId && t.isActive !== false &&
      sittingOf(t) === sitting && t.totalQuestions >= 0.9 * (total || 50)
  );
  return other ? { state: "other", test: other } : { state: "new" };
}

/** The id of the one active exam with this name, or null. */
export function findSeriesId(series, name) {
  const hits = series.filter((s) => s.isActive !== false && slugify(s.name) === slugify(name ?? ""));
  return hits.length === 1 ? String(hits[0]._id) : null;
}
