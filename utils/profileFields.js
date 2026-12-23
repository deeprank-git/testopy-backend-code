// utils/profileFields.js
//
// Checks the profile fields of PUT /api/users/me. Every field is optional in
// the request (absent = leave as is); a field that is sent must be valid.
// The frontend mirrors these rules in src/lib/profile-validation.ts.

import { normalizeMobile } from "./mobile.js";

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
export const USERNAME_RE = /^[a-z0-9_.]{3,30}$/;
// Letters (any script), spaces, dots, apostrophes and hyphens.
const PLACE_RE = /^[\p{L}\p{M}\s.'-]+$/u;

export const PROFILE_LIMITS = { name: 100, email: 254, address: 200, city: 60, country: 60 };

/**
 * Returns { error } for the first invalid field, or { fields } with the
 * cleaned values (trimmed, email/username lowercased, mobile as 10 digits)
 * of the fields that were sent. username "" means "remove my username".
 */
export const validateProfileFields = (body) => {
  const fields = {};
  const has = (k) => body[k] !== undefined;
  const str = (k) => (typeof body[k] === "string" ? body[k].trim() : null);

  for (const k of ["name", "email", "mobile", "username", "address", "city", "country"]) {
    if (has(k) && str(k) === null) return { error: `${k} must be text` };
  }

  if (has("name")) {
    const name = str("name");
    if (!name) return { error: "Please enter your full name" };
    if (name.length > PROFILE_LIMITS.name) return { error: "Name must be at most 100 characters" };
    fields.name = name;
  }

  if (has("email")) {
    const email = str("email").toLowerCase();
    if (!email) return { error: "Please enter your email address" };
    if (email.length > PROFILE_LIMITS.email || !EMAIL_RE.test(email)) {
      return { error: "Please enter a valid email address" };
    }
    fields.email = email;
  }

  if (has("mobile")) {
    const raw = str("mobile");
    if (raw) {
      const mobile = normalizeMobile(raw);
      if (!mobile) return { error: "Please enter a valid 10-digit mobile number" };
      fields.mobile = mobile;
    } else {
      fields.mobile = "";
    }
  }

  if (has("username")) {
    const username = str("username").toLowerCase();
    if (username && !USERNAME_RE.test(username)) {
      return {
        error: "Username must be 3–30 characters: letters, numbers, dots or underscores",
      };
    }
    fields.username = username;
  }

  if (has("address")) {
    const address = str("address");
    if (address.length > PROFILE_LIMITS.address) {
      return { error: "Address must be at most 200 characters" };
    }
    fields.address = address;
  }

  for (const [k, label] of [["city", "City"], ["country", "Country"]]) {
    if (!has(k)) continue;
    const value = str(k);
    if (value.length > PROFILE_LIMITS[k]) return { error: `${label} must be at most 60 characters` };
    if (value && !PLACE_RE.test(value)) return { error: `${label} can only contain letters` };
    fields[k] = value;
  }

  return { fields };
};
