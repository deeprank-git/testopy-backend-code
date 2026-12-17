// Illustrated profile avatars. Only the id is stored; the images live in the
// frontend (public/images/avatars/<id>.webp). Must match src/lib/avatars.ts
// in the frontend.

export const GENDERS = ["male", "female", "unspecified"];

const range = (prefix, n, from = 1) =>
  Array.from({ length: n - from + 1 }, (_, i) => `${prefix}${String(i + from).padStart(2, "0")}`);

// m00/f00 are the signature characters; m02/f02 are retired from the gallery
// but stay valid for anyone who already picked them.
export const AVATAR_IDS = new Set([
  ...range("m", 12, 0),
  ...range("f", 12, 0),
  ...range("n", 6),
]);

export const isAvatarId = (id) => typeof id === "string" && AVATAR_IDS.has(id);
export const isGender = (g) => GENDERS.includes(g);
