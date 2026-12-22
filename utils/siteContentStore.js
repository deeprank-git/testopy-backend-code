// utils/siteContentStore.js
//
// Cached reads of CMS section data, shared by the content controller and the
// email service (utils/emailContent.js). Entries expire after CACHE_TTL_MS so
// that when the API runs as several processes (PM2 cluster,
// ecosystem.config.cjs), a save handled by one process reaches the others
// within a minute; the process that handled the save clears its copy at once.
import SiteContent from "../models/SiteContent.js";

export const CACHE_TTL_MS = 60 * 1000;
const cache = new Map(); // key -> { data, at }

export const clearContentCache = () => cache.clear();

/** Saved data for one key ({} when never saved). A fresh copy, safe to mutate. */
export const getContentData = async (key) => {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) return structuredClone(hit.data);
  const doc = await SiteContent.findOne({ key }).lean();
  const data = doc?.data ?? {};
  cache.set(key, { data, at: Date.now() });
  return structuredClone(data);
};
