// controllers/scriptController.js — Admin → Scripts (see utils/scriptRunner.js)

import fs from "fs/promises";
import path from "path";
import mongoose from "mongoose";
import ScriptRun from "../models/ScriptRun.js";
import { CRON_LOG_DIR, publicScript } from "../utils/scriptCatalog.js";
import { LOG_MAX, findScript, getCatalog, ScriptRunError, startRun, stopRun } from "../utils/scriptRunner.js";

const RUN_SUMMARY = "-log"; // lists leave the (large) log out
const STARTED_BY = { path: "startedBy", select: "name email" };

const serverError = (res, message, error) =>
  res.status(500).json({ success: false, message, error: error.message });
const runNotFound = (res) => res.status(404).json({ success: false, message: "Run not found" });

// ✅ GET /api/admin/scripts — every script with its last run (no log).
export const listScripts = async (req, res) => {
  try {
    const scripts = getCatalog();
    const lastRuns = await ScriptRun.aggregate([
      { $match: { script: { $in: scripts.map((s) => s.key) } } },
      { $sort: { startedAt: -1, _id: -1 } },
      { $group: { _id: "$script", run: { $first: "$$ROOT" } } },
      { $project: { "run.log": 0 } },
    ]);
    await ScriptRun.populate(lastRuns, { path: "run.startedBy", select: "name email" });
    const byKey = new Map(lastRuns.map((r) => [r._id, r.run]));
    res.status(200).json({
      success: true,
      data: scripts.map((s) => ({ ...publicScript(s), lastRun: byKey.get(s.key) ?? null })),
    });
  } catch (error) {
    serverError(res, "Error fetching scripts", error);
  }
};

// ✅ GET /api/admin/scripts/:key/runs — the script's latest runs (no log). ?limit=1..50 (default 10)
export const listRuns = async (req, res) => {
  try {
    if (!findScript(req.params.key)) return res.status(404).json({ success: false, message: "Script not found" });
    const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 10));
    const runs = await ScriptRun.find({ script: req.params.key })
      .select(RUN_SUMMARY)
      .sort({ startedAt: -1, _id: -1 })
      .limit(limit)
      .populate(STARTED_BY)
      .lean();
    res.status(200).json({ success: true, data: runs });
  } catch (error) {
    serverError(res, "Error fetching runs", error);
  }
};

// ✅ POST /api/admin/scripts/:key/run — JSON { options } or multipart with
// `options` (JSON string) and `files`. 202 with the new run.
export const runScript = async (req, res) => {
  try {
    let options = req.body?.options ?? {};
    if (typeof options === "string") {
      try {
        options = JSON.parse(options);
      } catch {
        return res.status(400).json({ success: false, message: "options must be JSON" });
      }
    }
    const run = await startRun(req.params.key, options, { userId: req.user._id, files: req.files ?? [] });
    res.status(202).json({ success: true, message: "Script started", data: run });
  } catch (error) {
    if (error instanceof ScriptRunError) {
      return res.status(error.status).json({ success: false, message: error.message });
    }
    serverError(res, "Error starting script", error);
  }
};

// ✅ GET /api/admin/scripts/runs/:id — one run, with its log
export const getRun = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return runNotFound(res);
    const run = await ScriptRun.findById(req.params.id).populate(STARTED_BY).lean();
    if (!run) return runNotFound(res);
    res.status(200).json({ success: true, data: run });
  } catch (error) {
    serverError(res, "Error fetching run", error);
  }
};

// ✅ POST /api/admin/scripts/runs/:id/stop
export const stopScriptRun = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return runNotFound(res);
    const run = await ScriptRun.findById(req.params.id).select("status").lean();
    if (!run) return runNotFound(res);
    if (run.status !== "running") {
      return res.status(409).json({ success: false, message: "This run has already finished" });
    }
    if (!stopRun(run._id)) {
      // Marked running but no process here (left over from a crash): close it.
      await ScriptRun.updateOne(
        { _id: run._id, status: "running" },
        { $set: { status: "stopped", finishedAt: new Date() } }
      );
    }
    res.status(200).json({ success: true, message: "Stopping" });
  } catch (error) {
    serverError(res, "Error stopping run", error);
  }
};

// ✅ GET /api/admin/scripts/:key/cron-log — the end of the server cron job's
// log file for this script (the last LOG_MAX bytes). The file name comes from
// the catalogue, never from the request.
export const getCronLog = async (req, res) => {
  const script = findScript(req.params.key);
  if (!script?.cronLog) {
    return res.status(404).json({ success: false, message: "This script has no scheduled job" });
  }
  const file = path.join(CRON_LOG_DIR(), path.basename(script.cronLog));
  let handle;
  try {
    handle = await fs.open(file, "r");
    const { size, mtime } = await handle.stat();
    const length = Math.min(size, LOG_MAX);
    const buf = Buffer.alloc(length);
    await handle.read(buf, 0, length, size - length);
    let log = buf.toString("utf8");
    const truncated = size > length;
    if (truncated) log = log.slice(log.indexOf("\n") + 1); // drop the cut-off first line
    res.status(200).json({ success: true, data: { exists: true, log, truncated, updatedAt: mtime, size } });
  } catch (error) {
    if (error.code === "ENOENT") {
      return res.status(200).json({ success: true, data: { exists: false, log: "", truncated: false, updatedAt: null, size: 0 } });
    }
    serverError(res, "Error reading the job log", error);
  } finally {
    await handle?.close();
  }
};
