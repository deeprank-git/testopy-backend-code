// middleware/maintenance.js
//
// When admin Settings → Maintenance Mode is on, the API answers 503 to
// everyone except admins. A few routes stay open so the site can show its
// maintenance notice (GET /api/settings, /api/health, and GET /api/content for
// the notice's admin-edited text) and admins can sign in (login, refresh, logout).
//
// The setting is read at most every few seconds per process, not on every
// request; saving Settings clears the cached value (clearMaintenanceCache).

import jwt from "jsonwebtoken";
import Setting from "../models/Setting.js";

const CACHE_MS = 10 * 1000;
let cached = null; // { on: boolean, at: number }

export const clearMaintenanceCache = () => {
  cached = null;
};

const isOn = async () => {
  if (cached && Date.now() - cached.at < CACHE_MS) return cached.on;
  const setting = await Setting.findOne().select("maintenanceMode").lean();
  cached = { on: !!setting?.maintenanceMode, at: Date.now() };
  return cached.on;
};

const OPEN = [
  ["GET", "/api/settings"],
  ["GET", "/api/content"],
  ["GET", "/api/health"],
  ["POST", "/api/auth/login"],
  ["POST", "/api/auth/refresh"],
  ["POST", "/api/auth/logout"],
];

// Only the token is checked here (signature and role), not the user record:
// the route's own auth still runs afterwards and refuses anything it should.
const isAdminToken = (req) => {
  const header = req.headers.authorization ?? "";
  if (!header.startsWith("Bearer ")) return false;
  try {
    return jwt.verify(header.slice(7), process.env.JWT_SECRET)?.role === "admin";
  } catch {
    return false;
  }
};

export const maintenanceGate = async (req, res, next) => {
  try {
    if (req.method === "OPTIONS") return next();
    const path = (req.baseUrl + req.path).replace(/\/+$/, "") || "/";
    if (OPEN.some(([method, p]) => req.method === method && path === p)) return next();
    if (!(await isOn()) || isAdminToken(req)) return next();
    return res.status(503).json({
      success: false,
      maintenance: true,
      message: "The site is down for maintenance. Please check back soon.",
    });
  } catch {
    // If the setting can't be read, don't take the site down over it.
    return next();
  }
};
