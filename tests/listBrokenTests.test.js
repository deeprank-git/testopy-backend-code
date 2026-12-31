import mongoose from "mongoose";
import { connectTestDb, disconnectTestDb, clearTestDb } from "./testDb.js";
import Category from "../models/Category.js";
import Test from "../models/Test.js";
import TestSeries from "../models/TestSeries.js";
import { findBrokenTests, report } from "../scripts/listBrokenTests.js";

beforeAll(connectTestDb);
afterAll(disconnectTestDb);
afterEach(clearTestDb);

const makeTest = (title, testSeries, extra = {}) =>
  Test.create({
    title, testSeries, duration: 60, isPublished: true,
    sections: [{ name: "A", no_of_questions: 1, no_of_marks: 1, duration: 60 }],
    ...extra,
  });

test("lists tests whose exam is gone or not live, and changes nothing", async () => {
  const ssc = await Category.create({ name: "SSC" });
  const old = await Category.create({ name: "Old", isActive: false });
  const exam = (name, extra = {}) => TestSeries.create({ name, category: ssc._id, isPublished: true, ...extra });
  const steno = await exam("SSC Stenographer");
  await exam("SSC");
  const draft = await exam("Draft exam", { isPublished: false });
  const archived = await exam("Archived exam", { isActive: false });
  const oldCategory = await exam("Old exam", { category: old._id });
  const gone = new mongoose.Types.ObjectId();

  await makeTest("SSC Stenographer – Full Mock Test 10", gone);
  await makeTest("SSC Stenographer – Full Mock Test 2", gone, { isPublished: false });
  await makeTest("Railway Mock", gone);
  await makeTest("Archived already", gone, { isActive: false });
  await makeTest("Fine", steno._id);
  await makeTest("Fine PYQ", steno._id, { paperType: "previous_year" });
  await makeTest("In draft", draft._id);
  await makeTest("In archived", archived._id);
  await makeTest("In old category", oldCategory._id);
  const before = await Test.find().sort({ _id: 1 }).lean();

  const r = await findBrokenTests();
  expect(r.missing.map((t) => [t.title, t.published, t.likelyExam])).toEqual([
    ["Railway Mock", true, null],
    ["SSC Stenographer – Full Mock Test 2", false, "SSC Stenographer"],
    ["SSC Stenographer – Full Mock Test 10", true, "SSC Stenographer"],
  ]);
  expect(r.missing[0].seriesId).toBe(String(gone));
  expect(r.hidden.map((t) => [t.title, t.reason])).toEqual([
    ["In archived", "exam is archived"],
    ["In draft", "exam is a draft"],
    ["In old category", "category is archived or missing"],
  ]);
  expect(r.counts).toEqual({
    mock: { visible: 1, draft: 1, archived: 1, examNotLive: 5 },
    previous_year: { visible: 1, draft: 0, archived: 0, examNotLive: 0 },
  });
  expect(report(r)).toContain("Tests whose exam no longer exists: 3");
  expect(await Test.find().sort({ _id: 1 }).lean()).toEqual(before);
});
