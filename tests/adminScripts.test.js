import fs from "fs";
import path from "path";
import mongoose from "mongoose";
import request from "supertest";
import app from "../app.js";
import { connectTestDb, disconnectTestDb, clearTestDb } from "./testDb.js";
import User from "../models/Users.js";
import ScriptRun from "../models/ScriptRun.js";
import generateToken from "../utils/generateToken.js";
import { SCRIPTS, normalizeOptions } from "../utils/scriptCatalog.js";
import { LOG_MAX, markInterruptedRuns, setCatalogForTests, waitForRun } from "../utils/scriptRunner.js";

beforeAll(connectTestDb);
afterAll(disconnectTestDb);
afterEach(async () => {
  setCatalogForTests(null);
  await clearTestDb();
});

const script = (key) => SCRIPTS.find((s) => s.key === key);
const commands = (key, options, ctx = {}) =>
  script(key)
    .steps(normalizeOptions(script(key), options), ctx)
    .map((s) => [path.basename(s.cmd).replace(/\.exe$/i, ""), ...s.args, ...(s.cwd ? [`(in ${s.cwd})`] : [])]);

describe("script catalogue", () => {
  it("every script and option has a name and a description", () => {
    expect(SCRIPTS.map((s) => s.key)).toEqual([
      "testbook-import",
      "upload-papers",
      "broken-tests",
      "exam-alerts",
      "typing-seed",
      "category-logos",
      "drishti-current-affairs",
      "gktoday-current-affairs",
    ]);
    for (const s of SCRIPTS) {
      expect(s.name && s.description).toBeTruthy();
      for (const o of s.options) expect(o.label && o.description).toBeTruthy();
    }
  });

  it("builds each script's command from the ticked options", () => {
    expect(commands("testbook-import", {})).toEqual([["node", "scripts/importTestbookExams.js"]]);
    expect(commands("testbook-import", { update: true, details: true, refreshDates: true, limit: 20 })).toEqual([
      ["node", "scripts/importTestbookExams.js", "--update", "--details", "--refresh-dates", "--limit", "20"],
    ]);
    expect(commands("exam-alerts", { noNotify: true, dryRun: true })).toEqual([
      ["node", "scripts/syncExamAlerts.js", "--no-notify", "--dry-run"],
    ]);
    expect(commands("typing-seed", { dryRun: true })).toEqual([["node", "scripts/seedTypingTests.js", "--dry-run"]]);
    expect(commands("category-logos", { series: true }, { filesDir: "/tmp/x" })).toEqual([
      ["node", "scripts/importCategoryLogos.js", "/tmp/x", "--series"],
    ]);
    expect(commands("upload-papers", { publish: true, dryRun: true }, { filesDir: "/tmp/x" })).toEqual([
      ["node", "scripts/uploadPapers.js", "/tmp/x", "--publish", "--dry-run"],
    ]);
    const py = process.platform === "win32" ? "python" : "python3";
    expect(commands("drishti-current-affairs", { date: "2026-11-20" })).toEqual([
      [py, "scrapers/drishti/drishti_ias_scraper.py", "--output", "scrapers/drishti/drishti_articles.json", "--date", "20-11-2026"],
      [py, "scrapers/drishti/drishti_dump.py", "scrapers/drishti/drishti_articles.json", "--date", "20-11-2026"],
    ]);
    expect(commands("gktoday-current-affairs", { fetchOnly: true })).toEqual([
      [py, "gktoday_scraper.py", "(in scrapers/gktoday)"],
    ]);
  });

  it("rejects bad or contradictory options with a readable message", () => {
    const today = new Date("2026-11-28T12:00:00Z");
    const check = (key, o) => () => normalizeOptions(script(key), o, { today });
    expect(check("testbook-import", { refreshDates: true })).toThrow(/needs 'Fill websites/);
    expect(check("testbook-import", { details: true, refreshDates: true, dryRun: true })).toThrow(/can't be a dry run/);
    expect(check("testbook-import", { limit: 5 })).toThrow(/Max pages/);
    expect(check("testbook-import", { details: true, limit: 0 })).toThrow(/whole number/);
    expect(check("testbook-import", { details: true, limit: "5; rm -rf /" })).toThrow(/whole number/);
    expect(check("testbook-import", { bogus: true })).toThrow(/Unknown option/);
    expect(check("category-logos", { files: ["x"] })).toThrow(/Unknown option/);
    expect(check("drishti-current-affairs", { date: "2026-02-30" })).toThrow(/YYYY-MM-DD/);
    expect(check("drishti-current-affairs", { date: "2026-12-05" })).toThrow(/future/);
    // Unticked options and multipart's "true" strings are fine.
    expect(normalizeOptions(script("exam-alerts"), { dryRun: "true", noNotify: false })).toEqual({ dryRun: true });
  });
});

describe("/api/admin/scripts", () => {
  let auth;
  beforeEach(async () => {
    const admin = await User.create({ email: "admin@example.com", password: "Passw0rd!", role: "admin", name: "Ada" });
    auth = `Bearer ${generateToken(admin._id.toString(), admin.role)}`;
  });

  const node = (code) => ({ cmd: process.execPath, args: ["-e", code] });
  const testScript = (key, steps, extra = {}) => ({
    key,
    name: `Test ${key}`,
    group: "Test",
    description: "A test script.",
    options: [{ key: "fail", type: "boolean", label: "Fail", description: "Exit with an error." }],
    steps,
    ...extra,
  });

  const startAndWait = async (key, body = {}) => {
    const res = await request(app).post(`/api/admin/scripts/${key}/run`).set("Authorization", auth).send(body);
    if (res.status === 202) await waitForRun(res.body.data._id);
    return res;
  };

  it("is admin-only", async () => {
    const student = await User.create({ email: "s@example.com", password: "Passw0rd!", role: "student" });
    const res = await request(app)
      .get("/api/admin/scripts")
      .set("Authorization", `Bearer ${generateToken(student._id.toString(), student.role)}`);
    expect(res.status).toBe(403);
    expect((await request(app).get("/api/admin/scripts")).status).toBe(401);
  });

  it("shows the end of a script's scheduled-job log file", async () => {
    const dir = fs.mkdtempSync(path.join(process.env.TMPDIR || "/tmp", "cron-log-"));
    const prev = process.env.SCRAPER_CRON_LOG_DIR;
    process.env.SCRAPER_CRON_LOG_DIR = dir;
    try {
      const get = (key) => request(app).get(`/api/admin/scripts/${key}/cron-log`).set("Authorization", auth);

      let res = await get("drishti-current-affairs");
      expect(res.status).toBe(200);
      expect(res.body.data).toMatchObject({ exists: false, log: "" });

      fs.writeFileSync(path.join(dir, "drishti.log"), "===== Scheduled run =====\nFound 7 articles.\n");
      res = await get("drishti-current-affairs");
      expect(res.body.data).toMatchObject({ exists: true, truncated: false, log: expect.stringContaining("Found 7 articles.") });

      // Only the end of a big file, starting on a whole line.
      fs.writeFileSync(path.join(dir, "drishti.log"), "x".repeat(LOG_MAX) + "\nlast line\n");
      res = await get("drishti-current-affairs");
      expect(res.body.data.truncated).toBe(true);
      expect(res.body.data.log).toBe("last line\n");

      expect((await get("testbook-import")).status).toBe(404); // no scheduled job
      expect((await get("nope")).status).toBe(404);
      const scripts = (await request(app).get("/api/admin/scripts").set("Authorization", auth)).body.data;
      expect(scripts.filter((s) => s.hasCronLog).map((s) => s.key)).toEqual([
        "drishti-current-affairs",
        "gktoday-current-affairs",
      ]);
      expect(JSON.stringify(scripts)).not.toMatch(/\.log|govt_prep/); // no file paths
    } finally {
      process.env.SCRAPER_CRON_LOG_DIR = prev;
      if (prev === undefined) delete process.env.SCRAPER_CRON_LOG_DIR;
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("lists every real script with its options and no last run yet", async () => {
    const res = await request(app).get("/api/admin/scripts").set("Authorization", auth);
    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(SCRIPTS.length);
    expect(res.body.data[0]).toMatchObject({ key: "testbook-import", name: "Import exams from Testbook", lastRun: null });
    expect(res.body.data[0].options[0]).toEqual({
      key: "update",
      type: "boolean",
      label: "Update existing exams",
      description: expect.any(String),
    });
    expect(JSON.stringify(res.body.data)).not.toMatch(/importTestbookExams|steps/); // no command details
  });

  it("runs steps in order, records the log and shows it as the last run", async () => {
    setCatalogForTests([
      testScript("echo", (o) => [
        node("console.log('step one')"),
        node(o.fail ? "console.error('boom'); process.exit(3)" : "console.log('step two')"),
        node("console.log('step three')"),
      ]),
    ]);

    const ok = await startAndWait("echo");
    expect(ok.status).toBe(202);
    expect(ok.body.data).toMatchObject({ script: "echo", status: "running" });

    const run = await request(app).get(`/api/admin/scripts/runs/${ok.body.data._id}`).set("Authorization", auth);
    expect(run.body.data).toMatchObject({ status: "succeeded", exitCode: 0, startedBy: { name: "Ada" } });
    expect(run.body.data.log).toMatch(/step one[\s\S]*step two[\s\S]*step three/);
    expect(run.body.data.finishedAt).toBeTruthy();

    const failed = await startAndWait("echo", { options: { fail: true } });
    const failedRun = await ScriptRun.findById(failed.body.data._id).lean();
    expect([failedRun.status, failedRun.exitCode]).toEqual(["failed", 3]);
    expect(failedRun.log).toMatch(/boom/);
    expect(failedRun.log).not.toMatch(/step three/); // a failing step stops the rest

    const list = await request(app).get("/api/admin/scripts").set("Authorization", auth);
    expect(list.body.data[0].lastRun).toMatchObject({ _id: failed.body.data._id, status: "failed", options: { fail: true } });
    expect(list.body.data[0].lastRun.log).toBeUndefined();

    const runs = await request(app).get("/api/admin/scripts/echo/runs").set("Authorization", auth);
    expect(runs.body.data.map((r) => r.status)).toEqual(["failed", "succeeded"]);
  });

  it("allows one run per script at a time, and can stop it", async () => {
    setCatalogForTests([testScript("slow", () => [node("setTimeout(() => {}, 30000)"), node("console.log('never')")])]);
    const first = await request(app).post("/api/admin/scripts/slow/run").set("Authorization", auth).send({});
    expect(first.status).toBe(202);

    const second = await request(app).post("/api/admin/scripts/slow/run").set("Authorization", auth).send({});
    expect(second.status).toBe(409);
    expect(second.body.message).toMatch(/already running/);

    const stop = await request(app)
      .post(`/api/admin/scripts/runs/${first.body.data._id}/stop`)
      .set("Authorization", auth);
    expect(stop.status).toBe(200);
    await waitForRun(first.body.data._id);
    const run = await ScriptRun.findById(first.body.data._id).lean();
    expect(run.status).toBe("stopped");
    expect(run.log).not.toMatch(/never/);

    const again = await request(app).post(`/api/admin/scripts/runs/${first.body.data._id}/stop`).set("Authorization", auth);
    expect(again.status).toBe(409);
  });

  it("validates options and reports a missing program clearly", async () => {
    setCatalogForTests([
      testScript("missing", () => [{ cmd: "definitely-not-a-real-program-xyz", args: [] }]),
    ]);
    const bad = await startAndWait("missing", { options: { nope: true } });
    expect([bad.status, bad.body.message]).toEqual([400, "Unknown option(s): nope"]);
    expect((await startAndWait("unknown-script")).status).toBe(404);

    const res = await startAndWait("missing");
    const run = await ScriptRun.findById(res.body.data._id).lean();
    expect(run.status).toBe("failed");
    expect(run.log).toMatch(/isn't installed on the server/);
  });

  it("passes uploaded files to the script in a temp folder, then deletes it", async () => {
    setCatalogForTests([
      testScript(
        "files",
        (o, { filesDir }) => [node(`console.log(JSON.stringify([${JSON.stringify(filesDir)}, require('fs').readdirSync(${JSON.stringify(filesDir)}).sort()]))`)],
        {
          options: [
            { key: "files", type: "files", required: true, accept: [".png"], label: "Logos", description: "Images." },
          ],
        }
      ),
    ]);

    const none = await startAndWait("files");
    expect([none.status, none.body.message]).toEqual([400, "'Logos' are required"]);
    const wrongType = await request(app)
      .post("/api/admin/scripts/files/run")
      .set("Authorization", auth)
      .attach("files", Buffer.from("x"), "notes.txt");
    expect(wrongType.status).toBe(400);

    const res = await request(app)
      .post("/api/admin/scripts/files/run")
      .set("Authorization", auth)
      .field("options", JSON.stringify({}))
      .attach("files", Buffer.from("png"), "SSC Exams.png")
      .attach("files", Buffer.from("png"), "../SSC Exams.png");
    expect(res.status).toBe(202);
    await waitForRun(res.body.data._id);
    const run = await ScriptRun.findById(res.body.data._id).lean();
    expect(run.status).toBe("succeeded");
    const [dir, names] = JSON.parse(run.log.trim().split("\n").pop());
    expect(names).toEqual(["SSC Exams (2).png", "SSC Exams.png"]); // path stripped, clash renamed
    expect(run.files).toEqual(["SSC Exams.png", "SSC Exams (2).png"]);
    await new Promise((r) => setTimeout(r, 200));
    expect(fs.existsSync(dir)).toBe(false);
  });

  it("keeps only the end of a very long log", async () => {
    setCatalogForTests([testScript("loud", () => [node(`process.stdout.write('x'.repeat(${LOG_MAX + 5000}) + 'END')`)])]);
    const res = await startAndWait("loud");
    const run = await ScriptRun.findById(res.body.data._id).lean();
    expect(run.log.length).toBeLessThanOrEqual(LOG_MAX + 100);
    expect(run.logTruncated).toBe(true);
    expect(run.log).toMatch(/END/);
  });

  it("marks runs cut off by a restart as failed", async () => {
    const run = await ScriptRun.create({ script: "exam-alerts", log: "half way" });
    expect(await markInterruptedRuns()).toBe(1);
    const after = await ScriptRun.findById(run._id).lean();
    expect(after.status).toBe("failed");
    expect(after.finishedAt).toBeTruthy();
    expect(after.log).toMatch(/half way[\s\S]*server restarted/);
    // Its stop button closes a leftover run that has no process.
    const left = await ScriptRun.create({ script: "testbook-import" });
    const stop = await request(app).post(`/api/admin/scripts/runs/${left._id}/stop`).set("Authorization", auth);
    expect(stop.status).toBe(200);
    expect((await ScriptRun.findById(left._id).lean()).status).toBe("stopped");
    expect((await request(app).get(`/api/admin/scripts/runs/${new mongoose.Types.ObjectId()}`).set("Authorization", auth)).status).toBe(404);
  });
});
