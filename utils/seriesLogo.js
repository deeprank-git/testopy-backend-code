// The logo shown for a test series: its own image, or, when it has none, its
// category's. Admins set a logo once on the category and only upload one on
// a series that needs a different one.
//
// Responses carry the result as `logo`; `image` stays the series' own upload,
// which is what the admin form edits.

import Category from "../models/Category.js";

// For populate(): the category fields seriesLogo needs.
export const CATEGORY_LOGO = { path: "category", select: "image" };

const categoryImage = (category) =>
  category && typeof category === "object" && "image" in category ? category.image : "";

/**
 * Sets `logo` on a plain (lean) series object, and returns it. The category
 * must be populated with its image, or passed as `category` for a series
 * whose `category` is still an id.
 */
export function withLogo(series, category) {
  if (!series || typeof series !== "object") return series;
  series.logo = series.image || categoryImage(category ?? series.category) || "";
  return series;
}

/** withLogo for one lean series whose category is still an id. */
export async function withLogoLookup(series) {
  if (!series || series.image) return withLogo(series);
  const category = series.category
    ? await Category.findById(series.category).select("image").lean()
    : null;
  return withLogo(series, category);
}

/**
 * Replaces a populated category that was only fetched for its image with
 * its id again, so the response keeps its usual shape.
 */
export function withLogoKeepCategoryId(series) {
  withLogo(series);
  if (series?.category && typeof series.category === "object") series.category = series.category._id;
  return series;
}
