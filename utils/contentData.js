// utils/contentData.js
//
// Validation for CMS section data (SiteContent.data). The backend keeps no
// per-section field list (the frontend registry, src/lib/cms/, owns that). It
// only enforces the shape: a flat object of strings / booleans / lists of
// flat objects, sizes, and safety. Fields named *Html are rich text and go
// through sanitize-html; other strings are plain text that React escapes.
import sanitizeHtml from "sanitize-html";

const KEY_RE = /^[a-z][a-zA-Z0-9]*(\.[a-z][a-zA-Z0-9]*)*$/;
const FIELD_RE = /^[a-zA-Z][a-zA-Z0-9]{0,39}$/;
const MAX_STRING = 20000;
const MAX_LIST = 100;
const MAX_FIELDS = 60;
// The whole section, serialized. app.js parses /api/admin/content bodies with a
// 256kb limit, so this cap is what callers actually hit.
const MAX_TOTAL = 200 * 1024;
// Link and image fields are named like this (the frontend registry test
// enforces it: url/image field <=> name matches). Only these are link-checked.
export const LINK_FIELD_RE = /(^|[a-z])(href|url|image|photo|avatar|src)$/i;
const SAFE_LINK = /^(\/(?!\/)|#|https?:\/\/|mailto:|tel:)/i;

export const isValidContentKey = (key) => typeof key === "string" && key.length <= 80 && KEY_RE.test(key);

const HTML_OPTIONS = {
  allowedTags: [...sanitizeHtml.defaults.allowedTags, "img", "h1", "h2", "u", "s"],
  allowedAttributes: { a: ["href", "target", "rel"], img: ["src", "alt"] },
  allowedSchemes: ["http", "https", "mailto", "tel"],
  transformTags: { a: sanitizeHtml.simpleTransform("a", { rel: "noopener noreferrer" }) },
};

export const sanitizeRichText = (html) => sanitizeHtml(html, HTML_OPTIONS);

// One scalar value; returns [ok, cleaned] where cleaned === undefined means "drop".
const cleanScalar = (name, value) => {
  if (typeof value === "boolean") return [true, value];
  if (typeof value !== "string") return [false];
  if (value.length > MAX_STRING) return [false];
  const trimmed = value.trim();
  if (!trimmed) return [true, undefined];
  if (LINK_FIELD_RE.test(name) && !SAFE_LINK.test(trimmed)) return [false];
  return [true, name.endsWith("Html") ? sanitizeRichText(trimmed) : trimmed];
};

const cleanFlat = (obj) => {
  if (obj === null || typeof obj !== "object" || Array.isArray(obj)) return null;
  const entries = Object.entries(obj);
  if (entries.length > MAX_FIELDS) return null;
  const out = {};
  for (const [name, value] of entries) {
    if (!FIELD_RE.test(name)) return null;
    const [ok, cleaned] = cleanScalar(name, value);
    if (!ok) return null;
    if (cleaned !== undefined) out[name] = cleaned;
  }
  return out;
};

/** Returns { ok: true, data } or { ok: false, message }. */
export const cleanContentData = (data) => {
  const fail = (message = "Invalid content data") => ({ ok: false, message });
  if (data === null || typeof data !== "object" || Array.isArray(data)) return fail();
  if (JSON.stringify(data).length > MAX_TOTAL) return fail("This section is too large");
  const entries = Object.entries(data);
  if (entries.length > MAX_FIELDS) return fail("Too many fields");
  const out = {};
  for (const [name, value] of entries) {
    if (!FIELD_RE.test(name)) return fail(`Invalid field name "${name}"`);
    if (Array.isArray(value)) {
      if (value.length > MAX_LIST) return fail(`"${name}" has too many items`);
      const items = value.map(cleanFlat);
      if (items.some((i) => i === null)) return fail(`"${name}" has an invalid item`);
      out[name] = items;
      continue;
    }
    const [ok, cleaned] = cleanScalar(name, value);
    if (!ok) return fail(`"${name}" has an invalid value`);
    if (cleaned !== undefined) out[name] = cleaned;
  }
  return { ok: true, data: out };
};
