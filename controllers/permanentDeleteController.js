// controllers/permanentDeleteController.js
//
// DELETE /api/admin/<type>/:id/permanent — really removes a category, test
// series, test, question, exam alert or current affairs article, with everything inside it. (Plain
// DELETE /:id only archives.)
//
// Student results are never lost by accident: if any test involved has been
// attempted, nothing is deleted and the request answers 409. Only a single test
// can be deleted with its attempts, by confirming how many there are:
// DELETE /api/admin/tests/:id/permanent?deleteAttempts=<number>

import fs from "fs";
import mongoose from "mongoose";
import Category from "../models/Category.js";
import CurrentAffairs from "../models/CurrentAffairs.js";
import ExamAlert from "../models/ExamAlert.js";
import Pdf from "../models/Pdf.js";
import Question from "../models/Question.js";
import Report from "../models/Report.js";
import Test from "../models/Test.js";
import TestAttempt from "../models/TestAttempt.js";
import TestSeries from "../models/TestSeries.js";
import TypingTest from "../models/TypingTest.js";
import User from "../models/Users.js";
import { removeUpload, uploadPathFromUrl } from "../middleware/upload.js";
import { imagesOf, recalcTestTotals } from "./questionController.js";

/** A reason the item can't be deleted; sent to the admin as a 409. */
class InUseError extends Error {
  /** `attempts`: { total, students }, when the admin may choose to delete them too. */
  constructor(message, attempts) {
    super(message);
    this.attempts = attempts;
  }
}

async function assertNotAttempted(testIds) {
  const attempted = await TestAttempt.distinct("test", { test: { $in: testIds } });
  if (!attempted.length) return;
  const named = await Test.find({ _id: { $in: attempted } }).select("title").sort({ title: 1 }).limit(3).lean();
  const names = named.map((t) => `"${t.title}"`).join(", ");
  const more = attempted.length > named.length ? ` and ${attempted.length - named.length} more` : "";
  throw new InUseError(
    `Can't delete: students have attempted ${names}${more}. Archive it instead to keep their results.`
  );
}

// The helpers below delete children before parents, so a delete that fails
// halfway can simply be run again.

async function removeTests(testIds) {
  const questions = await Question.find({ test: { $in: testIds } })
    .select("image explanationImage options.image")
    .lean();
  const questionIds = questions.map((q) => q._id);
  const images = questions.flatMap(imagesOf);
  await Report.deleteMany({ $or: [{ test: { $in: testIds } }, { question: { $in: questionIds } }] });
  await Question.deleteMany({ test: { $in: testIds } });
  await Test.deleteMany({ _id: { $in: testIds } });
  for (const image of images) await removeUpload(image);
}

async function removeSeries(seriesIds, testIds) {
  await removeTests(testIds);
  // Alerts made from these exams' dates link to exam pages that are now gone.
  await ExamAlert.deleteMany({ testSeries: { $in: seriesIds } });
  await TestSeries.deleteMany({ _id: { $in: seriesIds } });
}

/** Deletes uploaded files, except any that a remaining category, series or article still uses. */
async function removeUploads(urls) {
  for (const url of new Set(urls.filter(Boolean))) {
    const file = uploadPathFromUrl(url);
    if (!file) continue;
    const used =
      (await Category.exists({ image: url })) ||
      (await CurrentAffairs.exists({ image: url })) ||
      (await TestSeries.exists({ $or: [{ image: url }, { notificationPdf: url }] }));
    if (!used) await fs.promises.unlink(file).catch(() => {});
  }
}

const testIdsOf = (seriesIds) => Test.find({ testSeries: { $in: seriesIds } }).distinct("_id");

/** Loads the item, runs `remove(item)`, and turns the outcome into a response. */
const permanentDelete = (Model, name, remove, filter = {}) => async (req, res) => {
  try {
    const { id } = req.params;
    const item = mongoose.isValidObjectId(id) ? await Model.findOne({ ...filter, _id: id }).lean() : null;
    if (!item) return res.status(404).json({ success: false, message: `${name} not found` });
    await remove(item, req);
    res.status(200).json({ success: true, message: `${name} permanently deleted` });
  } catch (error) {
    if (error instanceof InUseError) {
      return res.status(409).json({ success: false, message: error.message, attempts: error.attempts });
    }
    res.status(500).json({
      success: false,
      message: `Error deleting ${name.toLowerCase()}`,
      error: error.message,
    });
  }
};

export const permanentDeleteCategory = permanentDelete(Category, "Category", async (category) => {
  const series = await TestSeries.find({ category: category._id }).select("image notificationPdf").lean();
  const seriesIds = series.map((s) => s._id);
  const testIds = await testIdsOf(seriesIds);
  await assertNotAttempted(testIds);

  // A PDF must have a category, so these have to be dealt with first.
  const pdfs = await Pdf.countDocuments({ category: category._id });
  if (pdfs) {
    throw new InUseError(
      `Can't delete: ${pdfs} study material ${pdfs === 1 ? "PDF uses" : "PDFs use"} this category (archived ones count too). Move or delete ${pdfs === 1 ? "it" : "them"} first.`
    );
  }

  await removeSeries(seriesIds, testIds);
  // Alerts and typing tests stand on their own: they stay, without a category.
  await ExamAlert.updateMany({ category: category._id }, { $set: { category: null } });
  await TypingTest.updateMany({ category: category._id }, { $set: { category: null } });
  await Category.deleteOne({ _id: category._id });
  await removeUploads([category.image, ...series.flatMap((s) => [s.image, s.notificationPdf])]);
});

export const permanentDeleteTestSeries = permanentDelete(TestSeries, "Test series", async (series) => {
  const testIds = await testIdsOf([series._id]);
  await assertNotAttempted(testIds);
  await removeSeries([series._id], testIds);
  await removeUploads([series.image, series.notificationPdf]);
});

export const permanentDeleteTest = permanentDelete(Test, "Test", async (test, req) => {
  const total = await TestAttempt.countDocuments({ test: test._id });
  // The number must still be right: a student may have started the test since.
  if (total && String(req.query.deleteAttempts) !== String(total)) {
    const staff = await User.find({ role: { $ne: "student" } }).distinct("_id");
    const students = await TestAttempt.countDocuments({ test: test._id, user: { $nin: staff } });
    throw new InUseError(
      `Can't delete: "${test.title}" has been attempted. Archive it instead to keep the results.`,
      { total, students }
    );
  }
  await TestAttempt.deleteMany({ test: test._id });
  await removeTests([test._id]);
  const totalTests = await Test.countDocuments({ testSeries: test.testSeries, isActive: true });
  await TestSeries.updateOne({ _id: test.testSeries }, { $set: { totalTests } });
});

export const permanentDeleteQuestion = permanentDelete(Question, "Question", async (question) => {
  // Any attempt of the test counts: its result page lists every question.
  await assertNotAttempted([question.test]);
  await Report.deleteMany({ question: question._id });
  await Question.deleteOne({ _id: question._id });
  for (const image of imagesOf(question)) await removeUpload(image);
  await recalcTestTotals(question.test);
});

export const permanentDeleteCurrentAffairs = permanentDelete(CurrentAffairs, "Article", async (article) => {
  await CurrentAffairs.deleteOne({ _id: article._id });
  // Scraped articles link to images on other sites; only our uploads are files.
  if (article.image?.startsWith("/uploads/")) await removeUploads([article.image]);
});

export const permanentDeleteExamAlert = permanentDelete(
  ExamAlert,
  "Exam alert",
  async (alert) => {
    if (alert.testSeries) {
      // Made from an exam's dates: keep a hidden marker, or syncExamAlerts
      // would create (and announce) the same alert again.
      await ExamAlert.updateOne(
        { _id: alert._id },
        { $set: { isDeleted: true, isActive: false, autoSync: false } }
      );
    } else {
      await ExamAlert.deleteOne({ _id: alert._id });
    }
  },
  { isDeleted: { $ne: true } }
);
