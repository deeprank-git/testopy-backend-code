// scripts/clearCopiedSeriesLogos.js
//
// Clears test series logos that are only a copy of their category's logo, so
// those series show the category logo again (utils/seriesLogo.js) and follow
// it when an admin changes it. importCategoryLogos.js --series made these
// copies before series fell back to the category logo on their own.
//
// A series logo is cleared only when its file is byte-for-byte identical to
// its category's logo file. A series with a different logo, or whose file
// (or category file) is missing, is left alone. The cleared series' copy is
// deleted from uploads/.
//
// Usage (from testopy-backend-code/, ON THE MACHINE THE SERVER RUNS ON —
// the files are in its local uploads/ folder):
//   node scripts/clearCopiedSeriesLogos.js           # preview: lists what would be cleared, changes nothing
//   node scripts/clearCopiedSeriesLogos.js --apply   # clear them

import crypto from "crypto";
import fs from "fs";
import path from "path";
import { fileURLToPath, pathToFileURL } from "url";
import dotenv from "dotenv";
import mongoose from "mongoose";
import Category from "../models/Category.js";
import TestSeries from "../models/TestSeries.js";
import { removeOldUpload, serverUploadDir } from "./uploadFiles.js";

// Path on disk of a /uploads/... URL, or null if missing or outside uploadDir.
function uploadFile(url, uploadDir) {
  if (typeof url !== "string" || !url.startsWith("/uploads/")) return null;
  const file = path.resolve(uploadDir, url.slice("/uploads/".length));
  const rel = path.relative(uploadDir, file);
  if (!rel || rel.startsWith("..") || path.isAbsolute(rel)) return null;
  return fs.existsSync(file) && fs.statSync(file).isFile() ? file : null;
}

const hashFile = (file) => crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");

export async function clearCopiedLogos({ uploadDir, apply = false } = {}) {
  if (!uploadDir) throw new Error("uploadDir is required");
  const result = { applied: apply, cleared: [], missingSeriesFiles: [], missingCategoryFiles: [] };

  const categories = await Category.find({ image: { $nin: ["", null] } })
    .select("name image")
    .sort({ name: 1 })
    .lean();

  for (const category of categories) {
    const series = await TestSeries.find({ category: category._id, image: { $nin: ["", null] } })
      .select("name image")
      .sort({ name: 1 })
      .lean();
    if (!series.length) continue;

    const categoryFile = uploadFile(category.image, uploadDir);
    if (!categoryFile) {
      result.missingCategoryFiles.push(category.name);
      continue;
    }
    const categoryHash = hashFile(categoryFile);

    for (const s of series) {
      if (s.image === category.image) continue; // same file, not a copy: never delete it
      const file = uploadFile(s.image, uploadDir);
      if (!file) {
        result.missingSeriesFiles.push(s.name);
        continue;
      }
      if (hashFile(file) !== categoryHash) continue;

      if (apply) {
        // Filter on the value we read, so an admin upload made mid-run wins.
        const res = await TestSeries.updateOne({ _id: s._id, image: s.image }, { $set: { image: "" } });
        if (!res.modifiedCount) continue;
        removeOldUpload(s.image, uploadDir);
      }
      result.cleared.push({ series: s.name, category: category.name });
    }
  }
  return result;
}

function parseArgs(argv) {
  const opts = { apply: false };
  for (const a of argv) {
    if (a === "--apply") opts.apply = true;
    else throw new Error(`Unknown option: ${a}\nUsage: node scripts/clearCopiedSeriesLogos.js [--apply]`);
  }
  return opts;
}

async function main() {
  const { apply } = parseArgs(process.argv.slice(2));
  const backendRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
  dotenv.config({ path: path.join(backendRoot, ".env") });
  if (!process.env.mongoDB_URL) throw new Error("mongoDB_URL is not set (.env).");

  const uploadDir = serverUploadDir(backendRoot);

  const { default: connectDB } = await import("../db.js");
  await connectDB();
  try {
    const r = await clearCopiedLogos({ uploadDir, apply });
    const verb = apply ? "Cleared" : "Would clear";
    console.log(`${verb} ${r.cleared.length} test series logo(s) that copy their category's logo.`);
    for (const c of r.cleared) console.log(`  ${c.series}  (${c.category})`);
    if (r.missingCategoryFiles.length) {
      console.log(`\nSkipped categories whose logo file is not in uploads/:\n  ${r.missingCategoryFiles.join("\n  ")}`);
    }
    if (r.missingSeriesFiles.length) {
      console.log(`\nSkipped series whose logo file is not in uploads/:\n  ${r.missingSeriesFiles.join("\n  ")}`);
    }
    if (!apply) console.log("\nPreview only — nothing changed. Run again with --apply to clear them.");
  } finally {
    await mongoose.disconnect();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error("Clearing copied logos failed:", err.message);
    process.exit(1);
  });
}
