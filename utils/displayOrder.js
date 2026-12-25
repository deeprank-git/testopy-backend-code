// Display order shared by categories, test series and tests: a numeric `order`
// field (ascending) that admins set by dragging items in the Exams pages.

import mongoose from "mongoose";

/** The `order` that puts a new item after every item matching `filter`. */
export async function nextOrder(Model, filter = {}) {
  const last = await Model.findOne(filter).sort({ order: -1 }).select("order").lean();
  // Items saved before `order` existed count as 0.
  return last ? (last.order ?? 0) + 1 : 0;
}

/**
 * PATCH …/reorder handler. Body: { ids: [id, ...] } in display order. Each
 * listed item gets order = its index; unlisted ones are untouched.
 */
export const reorderHandler = (Model, { singular, plural }) => async (req, res) => {
  const { ids } = req.body ?? {};
  if (!Array.isArray(ids) || !ids.every((id) => mongoose.isValidObjectId(id))) {
    return res.status(400).json({
      success: false,
      message: `ids must be an array of ${singular} ids`,
    });
  }

  try {
    if (ids.length) {
      await Model.bulkWrite(
        ids.map((id, index) => ({
          updateOne: { filter: { _id: id }, update: { $set: { order: index } } },
        }))
      );
    }

    res.status(200).json({
      success: true,
      message: `${plural[0].toUpperCase()}${plural.slice(1)} reordered`,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: `Error reordering ${plural}`,
      error: error.message,
    });
  }
};
