// utils/scriptRunner.js
//
// Runs admin-panel scripts (utils/scriptCatalog.js) as child processes of the
// API server and records each run in ScriptRun:
//   - one run per script at a time (a unique index on running runs)
//   - a script's steps run in order; a failing step stops the rest
//   - stdout + stderr go to ScriptRun.log as they arrive (last LOG_MAX chars)
//   - commands are spawned without a shell, so options can't inject commands
// Runs live in this process: if the server restarts mid-run, the run is
// marked failed on the next start (markInterruptedRuns).

import { spawn } from "child_process";
import fs from "fs";
import os from "os";
import path from "path";
import ScriptRun from "../models/ScriptRun.js";
import { BACKEND_ROOT, SCRIPTS, normalizeOptions } from "./scriptCatalog.js";

export const LOG_MAX = 200_000;
const FLUSH_MS = 1500;

let catalog = SCRIPTS;
// Tests swap in scripts that don't touch the network or a real DB.
export const setCatalogForTests = (scripts) => {
  catalog = scripts ?? SCRIPTS;
};
export const getCatalog = () => catalog;
export const findScript = (key) => catalog.find((s) => s.key === key) ?? null;

export class ScriptRunError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

const active = new Map(); // runId -> { child, stopped, done }

// Uploaded files go to a fresh temp folder, under a safe version of their name.
const safeName = (original) => {
  const name = path.basename(Buffer.from(original, "latin1").toString("utf8"));
  return name.replace(/[^\p{L}\p{N} ._()-]/gu, "_").replace(/^\.+/, "_").slice(0, 120) || "file";
};

function saveFiles(files, opt) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "testopy-script-"));
  const names = [];
  for (const f of files) {
    const base = safeName(f.originalname);
    const ext = path.extname(base);
    if (!opt.accept.includes(ext.toLowerCase())) {
      fs.rmSync(dir, { recursive: true, force: true });
      throw new ScriptRunError(`'${base}' isn't an accepted file type (${opt.accept.join(", ")})`);
    }
    let name = base;
    for (let i = 2; names.includes(name); i++) name = `${path.basename(base, ext)} (${i})${ext}`;
    fs.writeFileSync(path.join(dir, name), f.buffer);
    names.push(name);
  }
  return { dir, names };
}

// Starts a run and returns its ScriptRun (status "running"). Throws
// ScriptRunError for bad input (400), unknown scripts (404) or a run of the
// same script already in progress (409).
export async function startRun(key, rawOptions, { userId = null, files = [] } = {}) {
  const script = findScript(key);
  if (!script) throw new ScriptRunError("Script not found", 404);

  let options;
  try {
    options = normalizeOptions(script, rawOptions ?? {});
  } catch (err) {
    throw new ScriptRunError(err.message);
  }
  const fileOpt = script.options.find((o) => o.type === "files");
  if (!fileOpt && files.length) throw new ScriptRunError("This script doesn't take files");
  if (fileOpt?.required && !files.length) throw new ScriptRunError(`'${fileOpt.label}' are required`);

  let saved = null;
  if (fileOpt && files.length) saved = saveFiles(files, fileOpt);
  const cleanup = () => saved && fs.rm(saved.dir, { recursive: true, force: true }, () => {});

  let run;
  try {
    await ScriptRun.init(); // the one-running-run index must exist before we rely on it
    run = await ScriptRun.create({ script: key, options, files: saved?.names ?? [], startedBy: userId });
  } catch (err) {
    cleanup();
    if (err.code === 11000) throw new ScriptRunError(`${script.name} is already running`, 409);
    throw err;
  }

  const steps = script.steps(options, { filesDir: saved?.dir });
  const entry = { child: null, stopped: false };
  entry.done = execute(run._id, steps, entry).finally(() => {
    active.delete(String(run._id));
    cleanup();
  });
  active.set(String(run._id), entry);
  return run;
}

async function execute(runId, steps, entry) {
  let log = "";
  let truncated = false;
  let dirty = false;
  const append = (text) => {
    log += text;
    if (log.length > LOG_MAX) {
      log = log.slice(log.length - LOG_MAX);
      truncated = true;
    }
    dirty = true;
  };
  const flush = async () => {
    if (!dirty) return;
    dirty = false;
    await ScriptRun.updateOne({ _id: runId }, { $set: { log, logTruncated: truncated } }).catch(() => {});
  };
  const timer = setInterval(flush, FLUSH_MS);

  let exitCode = 0;
  try {
    for (const step of steps) {
      if (entry.stopped) break;
      const cwd = path.resolve(BACKEND_ROOT, step.cwd ?? ".");
      append(`$ ${path.basename(step.cmd)} ${step.args.join(" ")}\n`);
      exitCode = await new Promise((resolve) => {
        let child;
        try {
          child = spawn(step.cmd, step.args, {
            cwd,
            env: { ...process.env, PYTHONUNBUFFERED: "1", PYTHONIOENCODING: "utf-8" },
            windowsHide: true,
          });
        } catch (err) {
          append(`Couldn't start ${step.cmd}: ${err.message}\n`);
          return resolve(-1);
        }
        entry.child = child;
        child.stdout.on("data", (d) => append(d.toString()));
        child.stderr.on("data", (d) => append(d.toString()));
        child.on("error", (err) => {
          append(
            err.code === "ENOENT"
              ? `Couldn't start '${step.cmd}': it isn't installed on the server (or not on PATH).\n`
              : `Couldn't start ${step.cmd}: ${err.message}\n`
          );
          resolve(-1);
        });
        child.on("close", (code, signal) => resolve(code ?? (signal ? -1 : 0)));
      });
      entry.child = null;
      if (exitCode !== 0) break;
    }
  } catch (err) {
    append(`\n${err.message}\n`);
    exitCode = -1;
  } finally {
    clearInterval(timer);
  }

  const status = entry.stopped ? "stopped" : exitCode === 0 ? "succeeded" : "failed";
  if (entry.stopped) append("\nStopped by an admin.\n");
  else if (exitCode !== 0) append(`\nFailed (exit code ${exitCode}).\n`);
  await ScriptRun.updateOne(
    { _id: runId },
    { $set: { status, exitCode, finishedAt: new Date(), log, logTruncated: truncated } }
  );
}

// Stops a running run. Returns false if it isn't running in this process.
export function stopRun(runId) {
  const entry = active.get(String(runId));
  if (!entry) return false;
  entry.stopped = true;
  entry.child?.kill();
  return true;
}

// Resolves once a run started in this process has finished (tests, shutdown).
export const waitForRun = (runId) => active.get(String(runId))?.done ?? Promise.resolve();

// On server start: runs still "running" belonged to a previous process.
export async function markInterruptedRuns() {
  const note = "\n[The server restarted while this was running, so it was stopped.]\n";
  const res = await ScriptRun.updateMany(
    { status: "running" },
    [{ $set: { status: "failed", finishedAt: "$$NOW", log: { $concat: [{ $ifNull: ["$log", ""] }, note] } } }],
    { updatePipeline: true }
  );
  return res.modifiedCount;
}
