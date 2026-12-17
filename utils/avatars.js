// Illustrated profile avatars. Only the id is stored; the images live in the
// frontend (public/images/avatars/<id>.webp). Must match src/lib/avatars.ts
// in the frontend.

export const GENDERS = ["male", "female", "unspecified"];

// Only the two signature characters: m00 (male) and f00 (female).
export const AVATAR_IDS = new Set(["m00", "f00"]);

export const isAvatarId = (id) => typeof id === "string" && AVATAR_IDS.has(id);
export const isGender = (g) => GENDERS.includes(g);
