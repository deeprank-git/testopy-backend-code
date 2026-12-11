// utils/slugifyUnicode.js
//
// Like utils/slugify.js but keeps any-script letters, combining marks
// (Bengali/Hindi vowel signs) and digits, so non-English titles still
// produce a usable URL slug.
export const slugifyUnicode = (value) =>
  String(value ?? "")
    .normalize("NFC")
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 120)
    .replace(/-+$/g, "");
