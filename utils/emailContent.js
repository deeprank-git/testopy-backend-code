// utils/emailContent.js
//
// The editable text of transactional emails (config/emailContent.js), merged
// from the CMS. Reads go through utils/siteContentStore.js (cached), never
// the controller.
import { EMAIL_SECTIONS } from "../config/emailContent.js";
import { getContentData } from "./siteContentStore.js";

const PLACEHOLDER = /\{\{\s*([\w-]+)\s*\}\}/g;

export const escapeHtml = (s = "") =>
  String(s).replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c],
  );

/** A section's default text: { slot: default }. */
export const emailDefaults = (key) =>
  Object.fromEntries(Object.entries(EMAIL_SECTIONS[key].fields).map(([k, f]) => [k, f.default]));

/** Defaults overlaid with saved slots (known slots, non-empty strings only). */
export const mergeEmailText = (key, saved) => {
  const t = emailDefaults(key);
  for (const slot of Object.keys(t)) {
    const v = saved?.[slot];
    if (typeof v === "string" && v.trim()) t[slot] = v;
  }
  return t;
};

/**
 * Fills {{x}} with vars[x] ("" when missing). With `html`, the text and the
 * values are HTML-escaped and new lines become <br>.
 */
export const renderPlaceholders = (text, vars = {}, { html = false } = {}) => {
  const esc = html ? escapeHtml : String;
  const out = esc(text).replace(PLACEHOLDER, (_, name) => esc(vars[name] ?? ""));
  return html ? out.replace(/\r?\n/g, "<br>") : out;
};

/** Names of placeholders in `data` the section doesn't offer (each once). */
export const placeholderErrors = (key, data) => {
  const allowed = new Set(EMAIL_SECTIONS[key]?.placeholders ?? []);
  const bad = new Set();
  for (const v of Object.values(data ?? {})) {
    if (typeof v !== "string") continue;
    for (const [, name] of v.matchAll(PLACEHOLDER)) if (!allowed.has(name)) bad.add(name);
  }
  return [...bad];
};

/** The text to send. Never throws: on any error it logs and returns the defaults. */
export const getEmailText = async (key) => {
  try {
    return mergeEmailText(key, await getContentData(key));
  } catch (error) {
    console.error(`Email text "${key}": using the defaults:`, error);
    return emailDefaults(key);
  }
};
