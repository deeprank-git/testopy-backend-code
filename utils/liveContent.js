// utils/liveContent.js
//
// What students can see: a test only while its exam (test series) is
// published and active and that exam's category is active. The test's own
// isPublished / isActive are checked by the callers as before.

import Category from "../models/Category.js";
import TestSeries from "../models/TestSeries.js";

// Ids of every exam students can see.
export const liveSeriesIds = async () => {
  const activeCategoryIds = await Category.find({ isActive: true }).distinct("_id");
  return TestSeries.find({ isPublished: true, isActive: true, category: { $in: activeCategoryIds } }).distinct("_id");
};

// Whether students can see this one exam.
export const isSeriesLive = async (seriesId) => {
  if (!seriesId) return false;
  const series = await TestSeries.findById(seriesId).select("isPublished isActive category").lean();
  if (!series?.isPublished || !series.isActive) return false;
  return !!(await Category.exists({ _id: series.category, isActive: true }));
};
