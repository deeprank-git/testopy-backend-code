import { slugifyUnicode } from "../utils/slugifyUnicode.js";

describe("slugifyUnicode", () => {
  it("lowercases and hyphenates English", () => {
    expect(slugifyUnicode("KP Constable Main Paper 2026 (29 Nov) | PDF")).toBe("kp-constable-main-paper-2026-29-nov-pdf");
  });
  it("keeps Bengali and Hindi letters including vowel signs", () => {
    expect(slugifyUnicode("সাধারণ বিজ্ঞান – প্রশ্ন")).toBe("সাধারণ-বিজ্ঞান-প্রশ্ন");
    expect(slugifyUnicode("सामान्य ज्ञान 2026")).toBe("सामान्य-ज्ञान-2026");
  });
  it("trims hyphens and caps length at 120", () => {
    expect(slugifyUnicode("  --Hello--  ")).toBe("hello");
    expect(slugifyUnicode("a".repeat(200))).toHaveLength(120);
  });
  it("returns empty string for symbol-only input", () => {
    expect(slugifyUnicode("!!! ---")).toBe("");
  });
});
