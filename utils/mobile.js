// utils/mobile.js
//
// Indian mobile numbers: 10 digits starting 6–9, optionally written with a
// +91 / 91 / 0 prefix and spaces or dashes. Stored as the bare 10 digits so
// every number looks the same in the database.

export const normalizeMobile = (value) => {
  if (typeof value !== "string") return null;
  let digits = value.replace(/[\s()-]/g, "");
  if (digits.startsWith("+")) digits = digits.slice(1);
  if (!/^\d+$/.test(digits)) return null;
  if (digits.length === 12 && digits.startsWith("91")) digits = digits.slice(2);
  else if (digits.length === 11 && digits.startsWith("0")) digits = digits.slice(1);
  return /^[6-9]\d{9}$/.test(digits) ? digits : null;
};
