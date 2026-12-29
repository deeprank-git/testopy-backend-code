// scripts/importPapers.js
//
// Turns the exam-paper PDFs in our Google Drive folder into tests on the site,
// and keeps track of which papers are done. One PDF usually holds ~40 papers
// (one per shift), so everything is tracked per paper, not per PDF.
//
// Usage (from testopy-backend-code/, needs `pip install -r scripts/papers/requirements.txt`):
//   node scripts/importPapers.js sync                 # fetch new Drive PDFs, cut them into papers
//   node scripts/importPapers.js status [--all]       # what's uploaded, what's next
//   node scripts/importPapers.js check [key…]         # validate converted papers, cut out figures
//   node scripts/importPapers.js upload [key…] [--dry-run] [--publish]
//
// Everything lives in papers/ (gitignored):
//   todo/<key>.pdf + <key>.prompt.txt   give both to the AI
//   json/<key>.json                     save its answer here (long ones: <key>.part1.json, .part2.json)
//   images/<key>/q<n>.png               figures, cut automatically; put your own there to replace one
//   tracker.json                        which paper came from which Drive file
//
// Uploads go through the site's admin API, so this runs on any computer and
// images land on the server. Settings (.env or environment):
//   TESTOPY_API_URL         e.g. https://api.testopy.com/api
//   TESTOPY_ADMIN_EMAIL / TESTOPY_ADMIN_PASSWORD
//   TESTOPY_DRIVE_FOLDER    optional, another Drive folder id ("anyone with the link")
//
// What's already uploaded is always read from the site itself, so papers added
// by hand or from another computer are recognised too: same exam and title, or
// same exam, date and shift with (nearly) all questions. An interrupted upload
// is continued: only the missing questions are added. New tests are drafts
// unless --publish is given. Existing questions are never changed.

import fs from "fs";
import path from "path";
import { spawnSync } from "child_process";
import { fileURLToPath, pathToFileURL } from "url";
import dotenv from "dotenv";
import { slugify } from "../utils/slugify.js";

const BACKEND_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const TOOLS = path.join(BACKEND_ROOT, "scripts/papers/pdf_tools.py");
const PROMPT = path.join(BACKEND_ROOT, "scripts/papers/PROMPT.md");
const DEFAULT_FOLDER = "1iNECkWvkZxZKrNJpv-W4Wd0NQ2w7cntZ";

// Drive files and folders that aren't papers to import. ApnaTest's book has only
// the 25 English questions of each shift, and forbids reproduction.
const SKIP = [/study material/i, /apnatest/i];

// Known exam patterns; for other exams the AI reads the sections off the paper.
const section = (name, questions, marks, minutes) => ({ name, questions, marks, minutes });
const PATTERNS = {
  "SSC CGL|Tier-I": [
    section("General Intelligence and Reasoning", 25, 50, 15),
    section("General Awareness", 25, 50, 15),
    section("Quantitative Aptitude", 25, 50, 15),
    section("English Comprehension", 25, 50, 15),
  ],
};

const LETTERS = "ABCDE";
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sept", "Oct", "Nov", "Dec"];

// ---------------------------------------------------------------- papers

/** What we know about a paper before it's converted. Unknown fields are null. */
export function metaFor({ exam, date, shift }, where) {
  const tier = /tier[\s_-]*(II|2)(?![a-z0-9])/i.test(where) ? "Tier-II" : /tier[\s_-]*(I|1)(?![a-z0-9])/i.test(where) ? "Tier-I" : null;
  const [, series = null, year] = exam?.match(/^(.*?) (20\d\d)$/) ?? [];
  const [y, m, d] = date.split("-");
  const name = [series, year, tier].filter(Boolean).join(" ");
  return {
    paperKey: slugify([series ?? path.basename(where, ".pdf").slice(0, 40), year, tier, date, "shift", shift].filter(Boolean).join("-")),
    series,
    title: series ? `${name} (${d} ${MONTHS[m - 1]} ${y}, Shift ${shift}) – Previous Year Paper` : null,
    paperType: "previous_year",
    examDate: date,
    sections: PATTERNS[`${series}|${tier}`] ?? null,
  };
}

/** The prompt for one paper, with its details filled in. */
export function promptFor(meta, template = fs.readFileSync(PROMPT, "utf8")) {
  const shown = {
    ...meta,
    series: meta.series ?? "exam name as on our site, e.g. SSC CGL",
    title: meta.title ?? "e.g. SSC CGL 2024 Tier-II (18 Jan 2025) – Previous Year Paper",
    sections: meta.sections ?? [section("section name from the paper", 25, 50, 15)],
    questions: [],
  };
  const incomplete = !meta.series || !meta.title || !meta.sections;
  const note = incomplete
    ? "Start from this object. `series`, `title` or `sections` may be placeholders: replace those with what the paper says " +
      '(per section: number of questions, total marks, minutes). `paperType` is "previous_year" for a real exam paper, with its ' +
      '`examDate` as YYYY-MM-DD, or "mock" for a practice paper, with `examDate` null. Copy the other values unchanged:'
    : "Start from this object and copy its values unchanged:";
  return template
    .replace("{{META_NOTE}}", () => note)
    .replace("{{META}}", () => JSON.stringify(shown, null, 2))
    .replaceAll("{{KEY}}", () => meta.paperKey);
}

const parseJson = (text) => JSON.parse(text.replace(/^\uFEFF/, "").trim().replace(/^```\w*\s*|\s*```$/g, ""));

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

const isText = (v) => typeof v === "string" && v.trim() !== "";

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
    if (printed && printed !== q.correctAnswer) {
      errors.push(`${at}: answer is ${q.correctAnswer} but the PDF's answer key says ${printed}`);
    }
    const all = [q.questionText, q.explanation, ...options].join(" ");
    if (/\\[a-z]{2,}|<\/?(sup|sub|b|i|u|br)\b/i.test(all)) errors.push(`${at}: contains LaTeX or HTML, which the site shows as raw code`);
    if (/pinnacle|apnatest|testbook|https?:|www\./i.test(all)) errors.push(`${at}: mentions a publisher or website`);
    const filled = options.filter(isText).map((o) => o.trim());
    if (new Set(filled).size !== filled.length) reviews.push(`${at}: two options are the same`);
    if (isText(q.review)) reviews.push(`${at}: ${q.review.trim()}`);
  }
  return { errors, reviews };
}

// ---------------------------------------------------------------- matching with the site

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

// ---------------------------------------------------------------- the site's API

export function apiClient(baseUrl) {
  let token = null;
  const call = async (method, route, body) => {
    const isForm = body instanceof FormData;
    const res = await fetch(`${baseUrl.replace(/\/+$/, "")}${route}`, {
      method,
      headers: {
        ...(token && { Authorization: `Bearer ${token}` }),
        ...(body && !isForm && { "Content-Type": "application/json" }),
      },
      body: isForm ? body : body && JSON.stringify(body),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error([json.message ?? `${method} ${route}: HTTP ${res.status}`, json.error].filter(Boolean).join(": "));
    return json;
  };
  return {
    call,
    async login(email, password) {
      const res = await call("POST", "/auth/login", { email, password });
      if (res.user?.role !== "admin") throw new Error("That account is not an admin.");
      token = res.token;
    },
  };
}

const csvCell = (v) => `"${String(v).replace(/"/g, '""')}"`;
const CSV_COLUMNS = ["test", "section", "questionText", "option1", "option2", "option3", "option4", "option5", "correctAnswer", "marks", "explanation", "order"];

/** Creates the test if needed and adds the questions it doesn't have yet. */
export async function uploadPaper(api, paper, { seriesId, test, imageOf = () => null }) {
  if (!test) {
    ({ data: test } = await api.call("POST", "/admin/tests", {
      title: paper.title,
      testSeries: seriesId,
      paperType: paper.paperType,
      ...(paper.examDate && { examDate: paper.examDate }),
      sections: paper.sections.map((s) => ({
        name: s.name, no_of_questions: s.questions, no_of_marks: s.marks, duration: s.minutes,
      })),
    }));
  }
  const { data: existing } = await api.call("GET", `/admin/questions?test=${test._id}`);
  const have = new Set(existing.map((q) => q.order));
  // Our questions are numbered from 1 like the paper; the admin panel numbers from 0.
  if (have.has(0)) throw new Error("its questions on the site were added by hand; finish it in the admin panel");
  const missing = paper.questions.filter((q) => !have.has(q.number));

  const rows = [];
  const withImage = [];
  for (const q of missing) {
    const s = paper.sections.find((x) => x.name === q.section);
    const fields = {
      options: q.options.map((o, i) => (isText(o) ? o.trim() : `Figure (${LETTERS[i].toLowerCase()})`)),
      answer: LETTERS.indexOf(q.correctAnswer),
      marks: s.marks / s.questions,
      explanation: (q.explanation ?? "").trim(),
      order: q.number,
    };
    if (q.figure) withImage.push({ q, fields });
    else {
      rows.push([
        test._id, q.section, q.questionText.trim(), ...fields.options, ...(fields.options.length === 4 ? [""] : []),
        fields.answer + 1, fields.marks, fields.explanation, fields.order,
      ]);
    }
  }

  // Text questions in one go, through the same CSV upload the admin panel uses.
  if (rows.length) {
    const form = new FormData();
    const csv = [CSV_COLUMNS, ...rows].map((r) => r.map(csvCell).join(",")).join("\n");
    form.append("file", new Blob([csv], { type: "text/csv" }), "questions.csv");
    await api.call("POST", "/admin/questions/bulk", form);
  }
  // The CSV can't carry images, so figure questions go one by one.
  const noImage = [];
  let added = rows.length;
  for (const { q, fields } of withImage) {
    const file = imageOf(q.number);
    if (!file) {
      noImage.push(q.number);
      continue;
    }
    const form = new FormData();
    form.append("test", test._id);
    form.append("section", test.sections.find((s) => s.name === q.section)?._id ?? "");
    form.append("questionText", q.questionText.trim());
    form.append("options", JSON.stringify(fields.options.map((text) => ({ text }))));
    form.append("correctAnswer", String(fields.answer));
    form.append("marks", String(fields.marks));
    form.append("explanation", fields.explanation);
    form.append("order", String(fields.order));
    form.append("questionImage", new Blob([fs.readFileSync(file)], { type: "image/png" }), `q${q.number}.png`);
    await api.call("POST", "/admin/questions", form);
    added++;
  }
  return { test, added, noImage };
}

// ---------------------------------------------------------------- Google Drive

const unescapeHtml = (s) =>
  s.replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(n)).replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");

/** Entries of a public Drive folder page: [{ id, name, folder: boolean }]. */
export function parseDriveFolder(html) {
  const re = /href="https:\/\/drive\.google\.com\/(drive\/folders|file\/d)\/([\w-]+)[^"]*"[\s\S]*?flip-entry-title">([^<]*)</g;
  return [...html.matchAll(re)].map((m) => ({ id: m[2], name: unescapeHtml(m[3]).trim(), folder: m[1] !== "file/d" }));
}

async function listDrive(folderId, where = "") {
  const res = await fetch(`https://drive.google.com/embeddedfolderview?id=${folderId}#list`);
  if (!res.ok) throw new Error(`Can't open the Drive folder ${where || folderId} (HTTP ${res.status}). Is it shared with "anyone with the link"?`);
  const files = [];
  for (const e of parseDriveFolder(await res.text())) {
    const full = where ? `${where}/${e.name}` : e.name;
    if (SKIP.some((re) => re.test(e.name))) console.log(`  skipped  ${full}`);
    else if (e.folder) files.push(...(await listDrive(e.id, full)));
    else if (/\.pdf$/i.test(e.name)) files.push({ id: e.id, where: full });
  }
  return files;
}

async function download(id, file) {
  const res = await fetch(`https://drive.usercontent.google.com/download?id=${id}&export=download&confirm=t`);
  const data = Buffer.from(await res.arrayBuffer());
  if (!res.ok || data.subarray(0, 5).toString() !== "%PDF-") throw new Error("Drive did not return a PDF (is downloading allowed?)");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, data);
}

function pdfTools(...args) {
  const python = process.env.PYTHON_BIN || (process.platform === "win32" ? "python" : "python3");
  const run = spawnSync(python, [TOOLS, ...args], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  if (run.error) throw new Error(`Can't run ${python}: ${run.error.message}`);
  if (/No module named 'pymupdf'/.test(run.stderr)) {
    throw new Error("Python needs one package first: pip install -r scripts/papers/requirements.txt");
  }
  if (run.status !== 0) throw new Error(run.stderr.trim().split("\n").pop());
  return JSON.parse(run.stdout);
}

// ---------------------------------------------------------------- commands

const folders = (root) => ({
  pdfs: path.join(root, "pdfs"),
  todo: path.join(root, "todo"),
  json: path.join(root, "json"),
  images: path.join(root, "images"),
  tracker: path.join(root, "tracker.json"),
});

const readTracker = (dirs) =>
  fs.existsSync(dirs.tracker) ? JSON.parse(fs.readFileSync(dirs.tracker, "utf8")) : { sources: {}, papers: {} };

function saveTracker(dirs, tracker) {
  fs.writeFileSync(`${dirs.tracker}.tmp`, JSON.stringify(tracker, null, 2));
  fs.renameSync(`${dirs.tracker}.tmp`, dirs.tracker);
}

/** Cuts one downloaded PDF into papers and adds them to the tracker. */
export function addSource(dirs, tracker, { id, where }, pdf) {
  const { pages, papers, problems } = pdfTools("split", pdf);
  const found = papers.map((p) => ({ from: p.from, to: p.to, meta: metaFor(p, where) }));
  if (!found.length) {
    // No exam date + shift inside: treat the whole PDF as one paper.
    const paperKey = slugify(path.basename(where).replace(/\.pdf$/i, "").replace(/[._]+/g, " ").trim()) || id;
    found.push({ from: 1, to: pages, meta: { paperKey, series: null, title: null, paperType: "mock", examDate: null, sections: null } });
    if (pages > 40) problems.push(`no shifts recognised in ${pages} pages; it may hold several papers`);
  }
  const fresh = found.filter((p) => {
    const twin = tracker.papers[p.meta.paperKey];
    if (twin && twin.source !== id) problems.push(`${p.meta.paperKey} is already tracked from another PDF`);
    return !twin || twin.source === id;
  });
  fs.mkdirSync(dirs.todo, { recursive: true });
  const rangesFile = path.join(dirs.todo, ".ranges.json");
  fs.writeFileSync(rangesFile, JSON.stringify(
    fresh.map((p) => ({ from: p.from, to: p.to, out: path.join(dirs.todo, `${p.meta.paperKey}.pdf`) }))
  ));
  const keys = pdfTools("extract", pdf, rangesFile);
  fs.unlinkSync(rangesFile);
  fresh.forEach((p, i) => {
    tracker.papers[p.meta.paperKey] = { source: id, pages: `${p.from}-${p.to}`, meta: p.meta, answerKey: keys[i] };
    fs.writeFileSync(path.join(dirs.todo, `${p.meta.paperKey}.prompt.txt`), promptFor(p.meta));
    if (!Object.keys(keys[i]).length) problems.push(`${p.meta.paperKey}: no answer key could be read, so its answers can't be checked automatically`);
  });
  tracker.sources[id] = { file: where, addedAt: new Date().toISOString(), papers: fresh.length, problems };
  return tracker.sources[id];
}

async function sync(dirs) {
  const folder = process.env.TESTOPY_DRIVE_FOLDER || DEFAULT_FOLDER;
  fs.mkdirSync(dirs.json, { recursive: true });
  const tracker = readTracker(dirs);
  const files = await listDrive(folder);
  if (!files.length) console.log('No PDFs found. Is the folder shared with "anyone with the link"?');
  let failed = 0;
  for (const f of files) {
    if (tracker.sources[f.id]) {
      console.log(`  known    ${f.where}`);
      continue;
    }
    try {
      const pdf = path.join(dirs.pdfs, `${f.id}.pdf`);
      if (!fs.existsSync(pdf)) await download(f.id, pdf);
      const added = addSource(dirs, tracker, f, pdf);
      saveTracker(dirs, tracker);
      console.log(`  NEW      ${f.where}: ${added.papers} paper(s)`);
      for (const p of added.problems) console.log(`           ! ${p}`);
    } catch (err) {
      failed++;
      console.log(`  FAILED   ${f.where}: ${err.message}`);
    }
  }
  console.log(`\n${Object.keys(tracker.papers).length} papers tracked. Next: node scripts/importPapers.js status`);
  if (failed) process.exitCode = 1;
}

/** Tracked and converted papers together: [{ key, paper, answerKey, converted, errors, reviews }]. */
export function collectPapers(dirs) {
  const tracker = readTracker(dirs);
  const converted = readConverted(dirs.json);
  return [...new Set([...Object.keys(tracker.papers), ...converted.keys()])].map((key) => {
    const tracked = tracker.papers[key];
    // What the PDF itself told us wins over what the AI wrote.
    const known = Object.fromEntries(Object.entries(tracked?.meta ?? {}).filter(([, v]) => v !== null));
    if (tracked && !tracked.meta.series) delete known.paperType;
    const c = converted.get(key);
    const paper = { questions: [], paperType: tracked?.meta.paperType, ...c?.paper, ...known };
    const { errors, reviews } = c?.error ? { errors: [c.error], reviews: [] } : c ? checkPaper(paper, tracked?.answerKey) : { errors: [], reviews: [] };
    return { key, paper, converted: Boolean(c), tracked: Boolean(tracked), errors, reviews };
  });
}

/** Cuts missing figure pictures out of the paper's PDF. Returns the question numbers still without one. */
function ensureImages(dirs, p) {
  const dir = path.join(dirs.images, p.key);
  const lacking = () => p.paper.questions.filter((q) => q.figure && !fs.existsSync(path.join(dir, `q${q.number}.png`))).map((q) => q.number);
  const pdf = path.join(dirs.todo, `${p.key}.pdf`);
  if (lacking().length && fs.existsSync(pdf)) pdfTools("crop", pdf, dir, ...lacking().map(String));
  return lacking();
}

const needsImages = (dirs, key, numbers) =>
  `no picture for Q${numbers.join(", Q")}: save as ${path.relative(process.cwd(), path.join(dirs.images, key, `q${numbers[0]}.png`))} (question and options, PNG)`;

async function connect({ mustLogin }) {
  const { TESTOPY_API_URL: url, TESTOPY_ADMIN_EMAIL: email, TESTOPY_ADMIN_PASSWORD: password } = process.env;
  if (!url) throw new Error("Set TESTOPY_API_URL (e.g. https://api.testopy.com/api) in .env first.");
  const api = apiClient(url);
  if (email && password) await api.login(email, password);
  else if (mustLogin) throw new Error("Set TESTOPY_ADMIN_EMAIL and TESTOPY_ADMIN_PASSWORD in .env first.");
  else console.log("Not logged in (TESTOPY_ADMIN_EMAIL / _PASSWORD not set): drafts on the site are not visible.\n");
  const [{ data: series }, { data: tests }] = [await api.call("GET", "/test-series"), await api.call("GET", "/tests")];
  const seriesId = (name) => {
    const hits = series.filter((s) => s.isActive !== false && slugify(s.name) === slugify(name ?? ""));
    return hits.length === 1 ? String(hits[0]._id) : null;
  };
  return { api, url, tests, seriesId };
}

async function status(dirs, { all }) {
  const site = await connect({ mustLogin: false });
  const groups = {};
  const add = (group, line) => (groups[group] ??= []).push(line);
  for (const p of collectPapers(dirs)) {
    const { state, test } = siteState(p.paper, site.tests, site.seriesId(p.paper.series));
    const note = `${p.key}${p.reviews.length ? `  (${p.reviews.length} to review)` : ""}`;
    if (state === "done") add(test.isPublished ? "On the site, live" : "On the site, draft", note);
    else if (state === "other") add("Already on the site under another title", `${p.key}  = "${test.title}"`);
    else if (state === "archived") add("Archived on the site (left alone)", p.key);
    else if (p.errors.length) add("Converted, but needs fixing (run: check)", `${p.key}  ${p.errors.length} problem(s)`);
    else if (state === "partial") add("Partly uploaded (run: upload)", `${note}  ${test.totalQuestions} questions there`);
    else if (p.converted) add("Ready to upload (run: upload)", note);
    else add("To convert: give todo/<key>.pdf and todo/<key>.prompt.txt to the AI", p.key);
  }
  if (!Object.keys(groups).length) console.log("No papers yet. Run: node scripts/importPapers.js sync");
  for (const [name, lines] of Object.entries(groups)) {
    console.log(`${name}: ${lines.length}`);
    for (const l of all ? lines : lines.slice(0, 5)) console.log(`  ${l}`);
    if (!all && lines.length > 5) console.log(`  … ${lines.length - 5} more (--all shows everything)`);
    console.log();
  }
}

function pick(papers, keys) {
  const unknown = keys.filter((k) => !papers.some((p) => p.key === k));
  if (unknown.length) throw new Error(`Unknown paper: ${unknown.join(", ")}`);
  return papers.filter((p) => (keys.length ? keys.includes(p.key) : p.converted));
}

function check(dirs, { keys }) {
  const papers = pick(collectPapers(dirs), keys);
  if (!papers.length) console.log("No converted papers in papers/json yet.");
  for (const p of papers) {
    if (!p.converted) {
      console.log(`${p.key}: not converted yet`);
      continue;
    }
    const lacking = p.errors.length ? [] : ensureImages(dirs, p);
    const ok = !p.errors.length && !lacking.length;
    console.log(`${p.key}: ${ok ? `OK, ${p.paper.questions.length} questions` : "NOT READY"}`);
    for (const e of p.errors) console.log(`  x ${e}`);
    if (lacking.length) console.log(`  x ${needsImages(dirs, p.key, lacking)}`);
    for (const r of p.reviews) console.log(`  ? ${r}`);
    if (p.errors.length || lacking.length) process.exitCode = 1;
  }
}

async function upload(dirs, { keys, dryRun, publish }) {
  const papers = pick(collectPapers(dirs), keys);
  if (!papers.length) {
    console.log("No converted papers in papers/json yet.");
    return;
  }
  const site = await connect({ mustLogin: true });
  console.log(`Uploading to ${site.url}${dryRun ? " (dry run: nothing is saved)" : ""}\n`);
  let failed = 0;
  for (const p of papers) {
    const say = (what) => console.log(`${p.key}: ${what}`);
    const seriesId = site.seriesId(p.paper.series);
    const { state, test } = siteState(p.paper, site.tests, seriesId);
    try {
      if (state === "other") {
        say(`skipped, already on the site as "${test.title}"`);
        continue;
      }
      if (state === "archived") {
        say("skipped, it was archived on the site");
        continue;
      }
      if (state === "done" && (!publish || test.isPublished)) {
        say("skipped, already uploaded");
        continue;
      }
      if (!p.converted) throw new Error("not converted yet");
      if (p.errors.length) throw new Error(`${p.errors.length} problem(s); run: node scripts/importPapers.js check ${p.key}`);
      if (!seriesId) throw new Error(`no single active exam called "${p.paper.series}" on the site`);
      const lacking = ensureImages(dirs, p);
      let current = test;
      if (state !== "done") {
        if (dryRun) {
          say(`would ${state === "partial" ? "complete" : "create"} "${p.paper.title}"${lacking.length ? `, without Q${lacking.join(", Q")} (no picture)` : ""}`);
          continue;
        }
        const image = (n) => path.join(dirs.images, p.key, `q${n}.png`);
        const done = await uploadPaper(site.api, p.paper, {
          seriesId, test, imageOf: (n) => (fs.existsSync(image(n)) ? image(n) : null),
        });
        current = done.test;
        say(`${done.added} questions added to "${p.paper.title}"`);
        if (done.noImage.length) {
          failed++;
          console.log(`  x ${needsImages(dirs, p.key, done.noImage)}, then run upload again`);
          continue;
        }
      }
      if (!publish) continue;
      if (p.reviews.length) {
        console.log(`  not published: ${p.reviews.length} question(s) to review. Check them, empty their "review" in the JSON, and run again.`);
      } else if (dryRun) say("would publish");
      else {
        await site.api.call("PATCH", `/admin/tests/${current._id}`, { isPublished: true });
        say("published");
      }
    } catch (err) {
      failed++;
      say(`FAILED, ${err.message}`);
    }
  }
  if (failed) process.exitCode = 1;
}

export function parseArgs([command, ...rest]) {
  const opts = { command, keys: [], all: false, dryRun: false, publish: false };
  const allowed = { status: { "--all": "all" }, upload: { "--dry-run": "dryRun", "--publish": "publish" }, sync: {}, check: {} }[command];
  if (!allowed) throw new Error("Use one of: sync, status, check, upload");
  for (const a of rest) {
    if (allowed[a]) opts[allowed[a]] = true;
    else if (a.startsWith("-") || command === "sync" || command === "status") throw new Error(`Unknown option for ${command}: ${a}`);
    else opts.keys.push(a);
  }
  return opts;
}

export async function run(argv, root = path.join(BACKEND_ROOT, "papers")) {
  const opts = parseArgs(argv);
  await { sync, status, check, upload }[opts.command](folders(root), opts);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  dotenv.config({ path: path.join(BACKEND_ROOT, ".env"), quiet: true });
  run(process.argv.slice(2)).catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
}
