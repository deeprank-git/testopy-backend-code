// controllers/statsController.js
//
// Public site numbers shown on About Us, Current Affairs, etc. Every figure
// is counted from real data that a visitor could also see (published and
// active only), so the site never shows a made-up number.

import User from "../models/Users.js";
import Category from "../models/Category.js";
import TestSeries from "../models/TestSeries.js";
import Test from "../models/Test.js";
import TestAttempt from "../models/TestAttempt.js";
import CurrentAffairs from "../models/CurrentAffairs.js";

const TZ = "Asia/Kolkata";
const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

// Midnight today in India, as a UTC Date.
const startOfTodayIST = () => {
  const ist = new Date(Date.now() + IST_OFFSET_MS);
  ist.setUTCHours(0, 0, 0, 0);
  return new Date(ist.getTime() - IST_OFFSET_MS);
};

// ✅ GET /api/stats
export const getPublicStats = async (req, res) => {
  try {
    const live = { isPublished: true, isActive: true };
    // An exam counts only if a visitor can open it: published, active and in
    // an active category. A test counts only if its exam counts too.
    const activeCategoryIds = await Category.find({ isActive: true }).distinct("_id");
    const liveSeriesIds = await TestSeries.find({ ...live, category: { $in: activeCategoryIds } }).distinct("_id");
    const [students, tests, testsTaken, topics, days, caTotal, addedToday] = await Promise.all([
      User.countDocuments({ role: "student", isActive: { $ne: false } }),
      Test.countDocuments({ ...live, testSeries: { $in: liveSeriesIds } }),
      TestAttempt.countDocuments({ status: { $in: ["completed", "auto-submitted"] } }),
      CurrentAffairs.distinct("category", live),
      CurrentAffairs.aggregate([
        { $match: live },
        { $group: { _id: { $dateToString: { format: "%Y-%m-%d", date: "$date", timezone: TZ } } } },
        { $count: "n" },
      ]),
      CurrentAffairs.countDocuments(live),
      CurrentAffairs.countDocuments({ ...live, date: { $gte: startOfTodayIST() } }),
    ]);

    res.status(200).json({
      success: true,
      data: {
        students,
        exams: liveSeriesIds.length,
        tests,
        testsTaken,
        currentAffairs: {
          total: caTotal,
          topics: topics.filter(Boolean).length,
          daysCovered: days[0]?.n ?? 0,
          addedToday,
        },
      },
    });
  } catch (error) {
    res.status(500).json({ success: false, message: "Error fetching stats", error: error.message });
  }
};
