// utils/scriptCatalog.js
//
// The scripts admins can run from the admin panel (Admin → Scripts), with the
// name, description and options shown there. Each entry turns the admin's
// options into the exact commands to run (utils/scriptRunner.js runs them as
// child processes, without a shell, from the backend root).
//
// Option types: boolean (checkbox), number (whole number >= min), date
// ("YYYY-MM-DD", not in the future), files (uploaded with the run).

import path from "path";
import { fileURLToPath } from "url";

export const BACKEND_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const node = (script, args = []) => ({ cmd: process.execPath, args: [script, ...args] });
const pythonBin = () => process.env.PYTHON_BIN || (process.platform === "win32" ? "python" : "python3");
const python = (script, args = [], cwd) => ({ cmd: pythonBin(), args: [script, ...args], ...(cwd && { cwd }) });

const flags = (options, map) => Object.entries(map).filter(([key]) => options[key]).map(([, flag]) => flag);
const dryRun = {
  key: "dryRun",
  type: "boolean",
  label: "Dry run",
  description: "Show what would change without saving anything.",
};
// Where the server's daily cron jobs write their output (see the crontab).
// Scripts with a `cronLog` file name get a "View Job Run log" button.
export const CRON_LOG_DIR = () => process.env.SCRAPER_CRON_LOG_DIR || "/var/log/govt_prep/scrapers";

// "2026-11-28" -> "28-11-2026", the scrapers' format.
const dmy = (ymd) => ymd.split("-").reverse().join("-");

export const SCRIPTS = [
  {
    key: "testbook-import",
    name: "Import exams from Testbook",
    group: "Exams",
    description:
      "Reads the exam list on testbook.com/exams and adds the categories and exams we don't have yet. " +
      "New exams are created unpublished, so students don't see them until you add tests and publish. " +
      "Every run that isn't a dry run adds newly listed exams, whichever options are ticked.",
    options: [
      {
        key: "update",
        type: "boolean",
        label: "Update existing exams",
        description:
          "Rename exams and categories to match Testbook and move exams to their Testbook category. " +
          "Never changes descriptions, images, prices, tests or publish status.",
      },
      {
        key: "includeEmpty",
        type: "boolean",
        label: "Include empty categories",
        description: "Also create categories that have no exams on Testbook.",
      },
      {
        key: "details",
        type: "boolean",
        label: "Fill websites & important dates",
        description:
          "Read each exam's Testbook page and fill its official website and important dates where they're " +
          "still empty. About 1,600 pages, so this takes a while.",
      },
      {
        key: "refreshDates",
        type: "boolean",
        label: "Refresh imported dates",
        description:
          "With 'Fill websites & important dates': also update dates filled by an earlier import, e.g. " +
          "'December 2026' becomes the exact day. Dates an admin edited are kept. Can't be a dry run.",
      },
      {
        key: "logos",
        type: "boolean",
        label: "Download exam logos",
        description: "Download each exam's logo for exams that have no image. Images an admin uploaded are kept.",
      },
      {
        key: "limit",
        type: "number",
        min: 1,
        label: "Max pages / logos",
        description: "Read at most this many exam pages and download at most this many logos. Empty = all.",
      },
      dryRun,
    ],
    validate(o) {
      if (o.refreshDates && !o.details) return "'Refresh imported dates' needs 'Fill websites & important dates'";
      if (o.refreshDates && o.dryRun) return "'Refresh imported dates' can't be a dry run";
      if (o.limit !== undefined && !o.details && !o.logos) {
        return "'Max pages / logos' needs 'Fill websites & important dates' or 'Download exam logos'";
      }
      return null;
    },
    steps: (o) => [
      node("scripts/importTestbookExams.js", [
        ...flags(o, {
          update: "--update",
          includeEmpty: "--include-empty",
          details: "--details",
          refreshDates: "--refresh-dates",
          logos: "--logos",
          dryRun: "--dry-run",
        }),
        ...(o.limit !== undefined ? ["--limit", String(o.limit)] : []),
      ]),
    ],
  },
  {
    key: "upload-papers",
    name: "Upload exam papers",
    group: "Exams",
    description:
      "Creates tests with all their questions and figures from the paper files in papers/ready (made by " +
      "'node scripts/importPapers.js check'). Papers already on the site are skipped, so choosing the same " +
      "files again is safe. New tests are drafts until you publish them.",
    options: [
      {
        key: "files",
        type: "files",
        required: true,
        accept: [".json"],
        label: "Paper files",
        description: "The .json files from papers/ready, one per paper. Choose up to 10 at a time.",
      },
      {
        key: "publish",
        type: "boolean",
        label: "Publish",
        description:
          "Make the tests visible to students once complete, including chosen papers that are already here as " +
          "drafts. Papers with questions marked for review stay drafts.",
      },
      dryRun,
    ],
    steps: (o, { filesDir }) => [
      node("scripts/uploadPapers.js", [filesDir, ...flags(o, { publish: "--publish", dryRun: "--dry-run" })]),
    ],
  },
  {
    key: "broken-tests",
    name: "List tests students can't see",
    group: "Exams",
    description:
      "Lists tests whose exam no longer exists, is a draft or is archived, so students can't see them, and " +
      "counts the mock tests and papers they can see. Only reads the database: nothing is changed.",
    options: [],
    steps: () => [node("scripts/listBrokenTests.js")],
  },
  {
    key: "exam-alerts",
    name: "Create exam alerts from exam dates",
    group: "Exams",
    description:
      "Turns the exact upcoming important dates of published exams into exam alerts, and notifies students " +
      "about each new one. Alerts follow later date changes and are archived when a date is removed. " +
      "Alerts an admin edited or archived are left alone. Running it twice in a row changes nothing.",
    options: [
      {
        key: "noNotify",
        type: "boolean",
        label: "Don't notify students",
        description: "Create the alerts without sending each new one as a notification to all students.",
      },
      dryRun,
    ],
    steps: (o) => [node("scripts/syncExamAlerts.js", flags(o, { noNotify: "--no-notify", dryRun: "--dry-run" }))],
  },
  {
    key: "typing-seed",
    name: "Add starter typing tests",
    group: "Typing",
    description:
      "Adds the 15 starter typing tests (5 English, 5 Hindi, 5 Bengali). Tests that already exist are " +
      "left as they are, so it's safe to run again.",
    options: [dryRun],
    steps: (o) => [node("scripts/seedTypingTests.js", flags(o, { dryRun: "--dry-run" }))],
  },
  {
    key: "category-logos",
    name: "Set category logos from image files",
    group: "Exams",
    description:
      "Upload logo images named after categories, e.g. 'SSC Exams.png' or 'ssc-exams.webp'. Each file becomes " +
      "its category's image. Categories that already have an image keep it unless you tick 'Replace'.",
    options: [
      {
        key: "files",
        type: "files",
        required: true,
        accept: [".png", ".jpg", ".jpeg", ".webp", ".svg", ".gif"],
        label: "Logo files",
        description: "Name each file after its category. Files that match no category are listed in the log.",
      },
      {
        key: "series",
        type: "boolean",
        label: "Also set exam images",
        description: "Use each category's logo for its exams that have no image yet.",
      },
      {
        key: "overwrite",
        type: "boolean",
        label: "Replace existing category images",
        description: "Replace category images that are already set. Exam images are only ever filled when empty.",
      },
      dryRun,
    ],
    steps: (o, { filesDir }) => [
      node("scripts/importCategoryLogos.js", [
        filesDir,
        ...flags(o, { series: "--series", overwrite: "--overwrite", dryRun: "--dry-run" }),
      ]),
    ],
  },
  {
    key: "drishti-current-affairs",
    cronLog: "drishti.log",
    name: "Fetch Drishti IAS current affairs",
    group: "Current affairs",
    description:
      "Downloads one day's current affairs from drishtiias.com, with their images, and saves new articles " +
      "as published. Saved articles nobody has edited are updated with the latest text; articles you edited " +
      "keep your changes, and archived ones stay archived. " +
      "Needs Python and the scraper packages (scrapers/requirements.txt) on the server.",
    options: [
      {
        key: "date",
        type: "date",
        label: "Day",
        description: "The day to fetch. Empty = today.",
      },
      {
        key: "fetchOnly",
        type: "boolean",
        label: "Fetch only, don't save",
        description: "Download and list the articles without saving them.",
      },
    ],
    steps: (o) => {
      const file = "scrapers/drishti/drishti_articles.json";
      const date = o.date ? ["--date", dmy(o.date)] : [];
      return [
        python("scrapers/drishti/drishti_ias_scraper.py", ["--output", file, ...date]),
        ...(o.fetchOnly ? [] : [python("scrapers/drishti/drishti_dump.py", [file, ...date])]),
      ];
    },
  },
  {
    key: "gktoday-current-affairs",
    cronLog: "gktoday.log",
    name: "Fetch GKToday current affairs",
    group: "Current affairs",
    description:
      "Downloads today's articles from gktoday.in, with their images and categories, and saves new ones as " +
      "published. Saved articles nobody has edited are updated with the latest text; articles you edited " +
      "keep your changes, and archived ones stay archived. Needs Python, the scraper packages and " +
      "crawl4ai's browser (crawl4ai-setup) on the server.",
    options: [
      {
        key: "fetchOnly",
        type: "boolean",
        label: "Fetch only, don't save",
        description: "Download the articles without saving them.",
      },
    ],
    // The scraper writes gktoday_articles.json to its working folder, which is
    // where the dump reads it from.
    steps: (o) => [
      python("gktoday_scraper.py", [], "scrapers/gktoday"),
      ...(o.fetchOnly ? [] : [python("gktoday_dump.py", [], "scrapers/gktoday")]),
    ],
  },
];

// Checks the admin's options against the script's definition. Returns the
// cleaned options (only known keys; files are handled separately), or throws
// an Error with a message fit for the admin.
export function normalizeOptions(script, raw = {}, { today = new Date() } = {}) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("options must be an object");
  const known = new Map(script.options.map((o) => [o.key, o]));
  const unknown = Object.keys(raw).filter((k) => !known.has(k) || known.get(k).type === "files");
  if (unknown.length) throw new Error(`Unknown option(s): ${unknown.join(", ")}`);

  const out = {};
  for (const [key, value] of Object.entries(raw)) {
    const opt = known.get(key);
    if (value === undefined || value === null || value === "" || value === false) continue;
    if (opt.type === "boolean") {
      if (value !== true && value !== "true") throw new Error(`'${opt.label}' must be true or false`);
      out[key] = true;
    } else if (opt.type === "number") {
      const n = Number(value);
      if (!Number.isInteger(n) || n < (opt.min ?? 0) || n > 1_000_000) {
        throw new Error(`'${opt.label}' must be a whole number of at least ${opt.min ?? 0}`);
      }
      out[key] = n;
    } else if (opt.type === "date") {
      const d = typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T00:00:00Z`) : null;
      if (!d || Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== value) {
        throw new Error(`'${opt.label}' must be a date (YYYY-MM-DD)`);
      }
      // A day ahead of UTC is allowed: in India the date changes 5½ hours earlier.
      const latest = new Date(today.getTime() + 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
      if (value > latest) throw new Error(`'${opt.label}' can't be in the future`);
      out[key] = value;
    }
  }
  const error = script.validate?.(out);
  if (error) throw new Error(error);
  return out;
}

// What the admin panel needs to draw a script (no command details).
export const publicScript = ({ key, name, group, description, options, cronLog }) => ({
  key,
  name,
  group,
  description,
  hasCronLog: Boolean(cronLog),
  options: options.map(({ key: k, type, label, description: d, min, required, accept }) => ({
    key: k,
    type,
    label,
    description: d,
    ...(min !== undefined && { min }),
    ...(required && { required }),
    ...(accept && { accept }),
  })),
});
