// app.js
//
// Express app wiring only — no dotenv, DB connection, cron start, or
// app.listen(). Split out of index.js so it can be imported directly by
// tests (via supertest) without booting the real database connection or
// the auto-submit background job. index.js is the only thing that should
// actually run this app.

import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { maintenanceGate } from './middleware/maintenance.js';

import userRouter from './routes/authRoutes.js';

import categoryRoutes from './routes/categoryRoutes.js';
import adminCategoryRoutes from './routes/categoryAdminRoutes.js';

import testSeriesRoutes from './routes/testSeriesRoutes.js';
import testSeriesAdminRoutes from './routes/testSeriesAdminRoutes.js';

import testRoutes from './routes/testRoutes.js';
import testAdminRoutes from './routes/testAdminRoutes.js';

import questionRoutes from "./routes/questionRoutes.js";
import questionAdminRoutes from "./routes/questionAdminRoutes.js";

import testAttemptRoutes from "./routes/testAttemptRoutes.js";

import userRoutes from "./routes/userRoutes.js";
import userAdminRoutes from "./routes/userAdminRoutes.js";
import leaderboardRoutes from "./routes/leaderboardRoutes.js";

import currentAffairsRoutes from "./routes/currentAffairsRoutes.js";
import currentAffairsAdminRoutes from "./routes/currentAffairsAdminRoutes.js";
import mediaAdminRoutes from "./routes/mediaAdminRoutes.js";
import pdfRoutes from "./routes/pdfRoutes.js";
import pdfAdminRoutes from "./routes/pdfAdminRoutes.js";
import typingTestRoutes from "./routes/typingTestRoutes.js";
import typingAttemptRoutes from "./routes/typingAttemptRoutes.js";
import typingAdminRoutes from "./routes/typingAdminRoutes.js";
import pageRoutes from "./routes/pageRoutes.js";
import pageAdminRoutes from "./routes/pageAdminRoutes.js";
import reportAdminRoutes from "./routes/reportAdminRoutes.js";
import settingRoutes from "./routes/settingRoutes.js";
import settingAdminRoutes from "./routes/settingAdminRoutes.js";
import notificationRoutes from "./routes/notificationRoutes.js";
import scriptAdminRoutes from "./routes/scriptAdminRoutes.js";
import notificationAdminRoutes from "./routes/notificationAdminRoutes.js";
import examAlertRoutes from "./routes/examAlertRoutes.js";
import examAlertAdminRoutes from "./routes/examAlertAdminRoutes.js";
import searchRoutes from "./routes/searchRoutes.js";
import analyticsAdminRoutes from "./routes/analyticsAdminRoutes.js";
import contactRoutes from "./routes/contactRoutes.js";
import contactAdminRoutes from "./routes/contactAdminRoutes.js";
import statsRoutes from "./routes/statsRoutes.js";
import contentRoutes from "./routes/contentRoutes.js";
import contentAdminRoutes from "./routes/contentAdminRoutes.js";

import { UPLOAD_DIR } from "./middleware/upload.js";

const app = express();

// Behind Nginx in production (one proxy hop, see deployment.md), so req.ip
// should come from X-Forwarded-For. Without this every visitor would share
// Nginx's IP and the per-IP rate limits would lock out everyone at once.
// TRUST_PROXY overrides it (a number of hops, or "false").
const trustProxy = process.env.TRUST_PROXY ?? (process.env.NODE_ENV === "production" ? "1" : "false");
app.set("trust proxy", /^\d+$/.test(trustProxy) ? Number(trustProxy) : trustProxy === "true");

// Security headers. cross-origin resource policy is relaxed because the
// frontend, on another origin, shows images and files from /uploads.
app.use(helmet({ crossOriginResourcePolicy: { policy: "cross-origin" } }));

app.use(cors({
  origin: function (origin, callback) {
    const allowedOrigins = process.env.ALLOWED_ORIGINS
      ? process.env.ALLOWED_ORIGINS.split(',').map(o => o.trim())
      : ['http://localhost:3000', 'http://localhost:8080'];
    if (!origin || allowedOrigins.includes(origin)) {
      callback(null, true);
    } else {
      callback(new Error('Not allowed by CORS'));
    }
  },
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
  credentials: true,
  maxAge: 86400
}));

// CMS sections can be up to 200 KB (utils/contentData.js MAX_TOTAL), above
// express's 100 KB default. body-parser skips bodies that are already parsed,
// so the global parser below leaves these alone.
app.use("/api/admin/content", express.json({ limit: "256kb" }));
app.use(express.json());

// ✅ Serve uploaded media (images/videos/pdfs) statically
app.use("/uploads", express.static(UPLOAD_DIR));

// Admin Settings → Maintenance Mode: 503 for everyone but admins.
app.use('/api', maintenanceGate);

// ✅ AUTH
app.use('/api/auth', userRouter);

// ✅ CATEGORY
app.use('/api/categories', categoryRoutes);
app.use('/api/admin/categories', adminCategoryRoutes);

// ✅ TEST SERIES
app.use('/api/test-series', testSeriesRoutes);
app.use('/api/admin/test-series', testSeriesAdminRoutes);

// ✅ TESTS
app.use('/api/tests', testRoutes);
app.use('/api/admin/tests', testAdminRoutes);

app.use("/api/questions", questionRoutes);
app.use("/api/admin/questions", questionAdminRoutes);

app.use("/api/test-attempts", testAttemptRoutes);

// ✅ USERS (self-service + admin management)
app.use("/api/users", userRoutes);
app.use("/api/admin/users", userAdminRoutes);

// ✅ LEADERBOARD
app.use("/api/leaderboard", leaderboardRoutes);

// ✅ CURRENT AFFAIRS
app.use("/api/current-affairs", currentAffairsRoutes);
app.use("/api/admin/current-affairs", currentAffairsAdminRoutes);

// ✅ MEDIA (upload)
app.use("/api/admin/media", mediaAdminRoutes);

// ✅ STUDY-MATERIAL PDFs
app.use("/api/pdfs", pdfRoutes);
app.use("/api/admin/pdfs", pdfAdminRoutes);

// ✅ TYPING TESTS
app.use("/api/typing-tests", typingTestRoutes);
app.use("/api/typing-attempts", typingAttemptRoutes);
app.use("/api/admin/typing-tests", typingAdminRoutes);

// ✅ STATIC PAGES (About/Contact etc.)
app.use("/api/pages", pageRoutes);
app.use("/api/admin/pages", pageAdminRoutes);

// ✅ QUESTION REPORTS (admin review side; student side lives under /api/users/me/report-question)
app.use("/api/admin/reports", reportAdminRoutes);

// ✅ SITE SETTINGS
app.use("/api/settings", settingRoutes);
app.use("/api/admin/settings", settingAdminRoutes);

// ✅ CMS (static site text, admin CMS page)
app.use("/api/content", contentRoutes);
app.use("/api/admin/content", contentAdminRoutes);

// ✅ NOTIFICATIONS
app.use("/api/notifications", notificationRoutes);
app.use("/api/admin/notifications", notificationAdminRoutes);

// ✅ EXAM ALERTS
app.use("/api/exam-alerts", examAlertRoutes);
app.use("/api/admin/exam-alerts", examAlertAdminRoutes);

// ✅ CONTACT US (public form + admin inbox)
app.use("/api/contact", contactRoutes);
app.use("/api/admin/contact-messages", contactAdminRoutes);

// ✅ PUBLIC SITE STATS (real counts for About Us, Current Affairs, …)
app.use("/api/stats", statsRoutes);

// ✅ GLOBAL SEARCH
app.use("/api/search", searchRoutes);

// ✅ ADMIN ANALYTICS
app.use("/api/admin/analytics", analyticsAdminRoutes);

// ✅ ADMIN SCRIPTS (run import/sync/scraper scripts from the admin panel)
app.use("/api/admin/scripts", scriptAdminRoutes);

// ✅ HEALTH CHECK
app.get("/api/health", (req, res) => {
    res.status(200).json({ success: true, message: "GovtPrep API is running" });
});

// ✅ 404 - unknown route
app.use((req, res) => {
    res.status(404).json({ success: false, message: "Route not found" });
});

// ✅ GLOBAL ERROR HANDLER
app.use((err, req, res, next) => {
    console.error(err.stack);
    res.status(err.status || 500).json({
        success: false,
        message: err.message || "Internal server error",
    });
});

export default app;
