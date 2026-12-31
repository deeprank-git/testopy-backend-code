// scripts/importPapers.js
//
// Turns the exam-paper PDFs in our Google Drive folder into tests on the site,
// and keeps track of which papers are done. One PDF usually holds ~40 papers
// (one per shift), so everything is tracked per paper, not per PDF.
//
// Runs on your own computer, from testopy-backend-code/. Needs no login, and
// `pip install -r scripts/papers/requirements.txt` once.
//   node scripts/importPapers.js sync              # fetch new Drive PDFs, cut them into papers
//   node scripts/importPapers.js status [--all]    # what's live, what's next
//   node scripts/importPapers.js check [key…]      # validate converted papers, pack them for upload
// Then upload the files in papers/ready/ in the admin panel:
// Scripts → "Upload exam papers" (scripts/uploadPapers.js).
//
// Everything lives in papers/ (gitignored):
//   todo/<key>.pdf + <key>.prompt.txt   give both to the AI
//   json/<key>.json                     save its answer here (long ones: <key>.part1.json, .part2.json)
//   images/<key>/q<n>.png               figures, cut automatically; put your own there to replace one
//   images/<key>/q<n>a.png, q<n>b.png…  options that are pictures
//   ready/<key>.json                    checked, with the figures inside: upload these
//   tracker.json                        which paper came from which Drive file
//
// Optional environment: TESTOPY_DRIVE_FOLDER (another public Drive folder id),
// TESTOPY_API_URL (another site to compare with in `status`).

import fs from "fs";
import path from "path";
import { spawnSync } from "child_process";
import { fileURLToPath, pathToFileURL } from "url";
import dotenv from "dotenv";
import { slugify } from "../utils/slugify.js";
import { MONTHS, checkPaper, findSeriesId, pictureOptions, picturesOf, readConverted, siteState } from "./papers/rules.js";

const BACKEND_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const TOOLS = path.join(BACKEND_ROOT, "scripts/papers/pdf_tools.py");
const PROMPT = path.join(BACKEND_ROOT, "scripts/papers/PROMPT.md");
const DEFAULT_API = "https://api.testopy.com/api";
const DEFAULT_FOLDER = "1iNECkWvkZxZKrNJpv-W4Wd0NQ2w7cntZ";

// Drive files and folders that aren't papers to import. ApnaTest's book has only
// the 25 English questions of each shift, and forbids reproduction.
const APNATEST = /apnatest/i;
const SKIP = [/study material/i, APNATEST];

/** Why a PDF must not be imported, whatever its file is called, or null. `about` is its own title and first pages. */
export const unwantedBook = (about) => (APNATEST.test(about) ? "ApnaTest book: English questions only, and it forbids reproduction" : null);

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
  ready: path.join(root, "ready"),
  tracker: path.join(root, "tracker.json"),
});

const readTracker = (dirs) =>
  fs.existsSync(dirs.tracker) ? JSON.parse(fs.readFileSync(dirs.tracker, "utf8")) : { sources: {}, papers: {} };

function saveTracker(dirs, tracker) {
  fs.writeFileSync(`${dirs.tracker}.tmp`, JSON.stringify(tracker, null, 2));
  fs.renameSync(`${dirs.tracker}.tmp`, dirs.tracker);
}

/** Cuts one downloaded PDF into papers and adds them to the tracker. A book we can't use is only noted, as `skipped`. */
export function addSource(dirs, tracker, { id, where }, pdf) {
  const { pages, papers, problems, about } = pdfTools("split", pdf);
  const skipped = unwantedBook(about);
  if (skipped) return (tracker.sources[id] = { file: where, addedAt: new Date().toISOString(), papers: 0, problems: [], skipped });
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
    const known = tracker.sources[f.id];
    if (known) {
      console.log(known.skipped ? `  skipped  ${f.where} (${known.skipped})` : `  known    ${f.where}`);
      continue;
    }
    try {
      const pdf = path.join(dirs.pdfs, `${f.id}.pdf`);
      if (!fs.existsSync(pdf)) await download(f.id, pdf);
      const added = addSource(dirs, tracker, f, pdf);
      saveTracker(dirs, tracker);
      if (added.skipped) {
        fs.rmSync(pdf, { force: true });
        console.log(`  skipped  ${f.where} (${added.skipped})`);
        continue;
      }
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
    return { key, paper, answerKey: tracked?.answerKey ?? {}, converted: Boolean(c), errors, reviews };
  });
}

const imageFile = (dirs, key, name) => path.join(dirs.images, key, `q${name}.png`);

/** The names of a question's pictures, or null if some are missing. */
const imagesOf = (dirs, key, q) => picturesOf(q, (name) => fs.existsSync(imageFile(dirs, key, name)));

/** Cuts missing pictures out of the paper's PDF. Returns the question numbers still without them, and what to look at. */
function ensureImages(dirs, p) {
  const figures = p.paper.questions.filter((q) => q.figure);
  const lacking = () => figures.filter((q) => !imagesOf(dirs, p.key, q));
  const pdf = path.join(dirs.todo, `${p.key}.pdf`);
  const notes = [];
  if (lacking().length && fs.existsSync(pdf)) {
    const wanted = lacking().map((q) => `${q.number}:${pictureOptions(q)}`);
    const { whole } = pdfTools("crop", pdf, path.join(dirs.images, p.key), ...wanted);
    for (const n of whole) notes.push(`Q${n}: couldn't separate the figure from the text; trim ${path.relative(process.cwd(), imageFile(dirs, p.key, n))}`);
  }
  for (const q of figures) {
    const names = imagesOf(dirs, p.key, q);
    if (!names || !pictureOptions(q)) continue;
    if (names.length === 1) notes.push(`Q${q.number}: its options are shown inside the question's picture`);
    else if (names[0] !== `${q.number}`) notes.push(`Q${q.number}: only its options have pictures; check that the question needs none`);
  }
  return { lacking: lacking().map((q) => q.number), notes };
}

const needsImages = (dirs, key, numbers) =>
  `no picture for Q${numbers.join(", Q")}: save as ${path.relative(process.cwd(), imageFile(dirs, key, numbers[0]))} (only the figure, PNG)`;

/** What students can see on the site. Drafts need a login, so they are not included. */
async function liveSite() {
  const url = (process.env.TESTOPY_API_URL || DEFAULT_API).replace(/\/+$/, "");
  const get = async (route) => {
    const res = await fetch(url + route);
    if (!res.ok) throw new Error(`${url}${route}: HTTP ${res.status}`);
    return (await res.json()).data;
  };
  const [series, tests] = await Promise.all([get("/test-series"), get("/tests")]);
  return { url, tests, seriesId: (name) => findSeriesId(series, name) };
}

const readyFile = (dirs, key) => path.join(dirs.ready, `${key}.json`);

const isCorrected = (q) => typeof q.keyCorrection === "string" && q.keyCorrection.trim() !== "";

/**
 * Writes the one file to upload: the paper, its answer key and its figures (base64 PNG by name: "4", "4a"…).
 * The key leaves out corrected answers, so that the upload doesn't compare them with the wrong printed one.
 */
function pack(dirs, p) {
  const images = {};
  for (const q of p.paper.questions.filter((x) => x.figure)) {
    for (const name of imagesOf(dirs, p.key, q)) images[name] = fs.readFileSync(imageFile(dirs, p.key, name)).toString("base64");
  }
  fs.mkdirSync(dirs.ready, { recursive: true });
  const answerKey = { ...p.answerKey };
  for (const q of p.paper.questions.filter(isCorrected)) delete answerKey[q.number];
  fs.writeFileSync(readyFile(dirs, p.key), JSON.stringify({ ...p.paper, answerKey, images }));
}

async function status(dirs, { all }) {
  const site = await liveSite();
  const groups = {};
  const add = (group, line) => (groups[group] ??= []).push(line);
  for (const p of collectPapers(dirs)) {
    const { state, test } = siteState(p.paper, site.tests, site.seriesId(p.paper.series));
    const note = `${p.key}${p.reviews.length ? `  (${p.reviews.length} to review)` : ""}`;
    if (state === "done") add("Live on the site", p.key);
    else if (state === "other") add("Live on the site under another title", `${p.key}  = "${test.title}"`);
    else if (p.errors.length) add("Converted, but needs fixing (run: check)", `${p.key}  ${p.errors.length} problem(s)`);
    else if (fs.existsSync(readyFile(dirs, p.key))) add("Packed in papers/ready: upload in the admin panel, or publish if you already did", note);
    else if (p.converted) add("Converted (run: check)", note);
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
    const { lacking, notes } = p.errors.length ? { lacking: [], notes: [] } : ensureImages(dirs, p);
    const ok = !p.errors.length && !lacking.length;
    if (ok) pack(dirs, p);
    else fs.rmSync(readyFile(dirs, p.key), { force: true }); // never leave an outdated file to upload
    console.log(`${p.key}: ${ok ? `OK, ${p.paper.questions.length} questions` : "NOT READY"}`);
    for (const e of p.errors) console.log(`  x ${e}`);
    if (lacking.length) console.log(`  x ${needsImages(dirs, p.key, lacking)}`);
    for (const r of [...p.reviews, ...notes]) console.log(`  ? ${r}`);
    for (const q of p.paper.questions.filter(isCorrected)) {
      console.log(`  ! Q${q.number}: answer corrected from ${p.answerKey[q.number]} to ${q.correctAnswer}: ${q.keyCorrection.trim()}`);
    }
    if (!ok) process.exitCode = 1;
  }
  console.log(`\nUpload the OK ones from ${dirs.ready} in the admin panel: Scripts → Upload exam papers.`);
}

export function parseArgs([command, ...rest]) {
  const opts = { command, keys: [], all: false };
  const allowed = { status: { "--all": "all" }, sync: {}, check: {} }[command];
  if (!allowed) throw new Error("Use one of: sync, status, check");
  for (const a of rest) {
    if (allowed[a]) opts[allowed[a]] = true;
    else if (a.startsWith("-") || command === "sync" || command === "status") throw new Error(`Unknown option for ${command}: ${a}`);
    else opts.keys.push(a);
  }
  return opts;
}

export async function run(argv, root = path.join(BACKEND_ROOT, "papers")) {
  const opts = parseArgs(argv);
  await { sync, status, check }[opts.command](folders(root), opts);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  dotenv.config({ path: path.join(BACKEND_ROOT, ".env"), quiet: true });
  run(process.argv.slice(2)).catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
}
