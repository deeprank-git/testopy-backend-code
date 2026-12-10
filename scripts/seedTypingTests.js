// scripts/seedTypingTests.js
//
// Adds the starter typing tests (5 English, 5 Hindi, 5 Bengali) from
// scripts/data/typingPassages.js. Tests whose slug already exists are left
// untouched, so running it again changes nothing.
//
// Usage (from testopy-backend-code/):
//   node scripts/seedTypingTests.js --dry-run
//   node scripts/seedTypingTests.js

import path from "path";
import { fileURLToPath, pathToFileURL } from "url";
import dotenv from "dotenv";
import mongoose from "mongoose";
import TypingTest from "../models/TypingTest.js";
import { TYPING_SEED } from "./data/typingPassages.js";

export async function seedTypingTests({ dryRun = false } = {}) {
  const found = await TypingTest.find({ slug: { $in: TYPING_SEED.map((t) => t.slug) } })
    .select("slug")
    .lean();
  const existing = new Set(found.map((t) => t.slug));
  const toAdd = TYPING_SEED.filter((t) => !existing.has(t.slug));
  if (!dryRun) {
    // save() (not insertMany) so validators and the wordCount hook run.
    // Reverse order: lists show newest first, so English ends up on top.
    for (const t of [...toAdd].reverse()) await new TypingTest(t).save();
  }
  return { added: toAdd.map((t) => t.slug), skipped: existing.size };
}

async function main() {
  const args = process.argv.slice(2);
  const dryRun = args.includes("--dry-run");
  const unknown = args.filter((a) => a !== "--dry-run");
  if (unknown.length) throw new Error(`Unknown option: ${unknown[0]}`);

  const backendRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
  dotenv.config({ path: path.join(backendRoot, ".env") });
  if (!process.env.mongoDB_URL) throw new Error("mongoDB_URL is not set (.env).");

  const { default: connectDB } = await import("../db.js");
  await connectDB();
  try {
    const r = await seedTypingTests({ dryRun });
    for (const s of r.added) console.log(`  add  ${s}`);
    console.log(
      `\nTyping tests${dryRun ? " (dry run — nothing written)" : ""}: ${r.added.length} added, ${r.skipped} already there.`
    );
  } finally {
    await mongoose.disconnect();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error("Seeding failed:", err.message);
    process.exit(1);
  });
}
