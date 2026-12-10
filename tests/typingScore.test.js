import { normalizeText, scoreTyping } from "../utils/typingScore.js";

const base = { elapsedSeconds: 60, targetWpm: 3, passAccuracy: 90 };
const score = (passage, typed, extra = {}) => scoreTyping({ passage, typed, ...base, ...extra });

describe("normalizeText", () => {
  it("collapses whitespace, unifies digits, joins khanda ta", () => {
    expect(normalizeText("  a \n b\t c ")).toBe("a b c");
    expect(normalizeText("२०२६ ২০২৬")).toBe("2026 2026");
    expect(normalizeText("উত্\u200Dসব")).toBe("উৎসব");
  });
  it("normalises to NFC so both nukta spellings match", () => {
    expect(normalizeText("क़")).toBe(normalizeText("क़"));
  });
});

describe("scoreTyping", () => {
  it("scores a perfect attempt", () => {
    const r = score("The quick brown fox", "The quick brown fox");
    expect(r).toMatchObject({
      correctWords: 4,
      majorMistakes: 0,
      minorMistakes: 0,
      typedWords: 4,
      accuracy: 100,
      grossWpm: 4,
      netWpm: 4,
      passed: true,
    });
    expect(r.cpm).toBe(19);
  });

  it("counts case/punctuation-only differences as minor", () => {
    const r = score("India, is great.", "india is great");
    expect(r.minorMistakes).toBe(2);
    expect(r.majorMistakes).toBe(0);
    expect(r.accuracy).toBe(66.7); // (1 + 1) / 3
  });

  it("counts a wrong word as one major mistake", () => {
    const r = score("a b c d", "a x c d");
    expect(r.majorMistakes).toBe(1);
    expect(r.review.map((w) => w.status)).toEqual(["correct", "major", "correct", "correct"]);
  });

  it("does not shift after a skipped word", () => {
    const r = score("one two three four five", "one three four five");
    expect(r.majorMistakes).toBe(1);
    expect(r.correctWords).toBe(4);
    expect(r.review[1]).toEqual({ expected: "two", typed: "", status: "missing" });
  });

  it("counts an extra word", () => {
    const r = score("one two three", "one two extra three");
    expect(r.majorMistakes).toBe(1);
    expect(r.review.find((w) => w.status === "extra")).toEqual({ expected: "", typed: "extra", status: "extra" });
  });

  it("ignores the untyped rest of the passage", () => {
    const r = score("one two three four five six", "one two three");
    expect(r.majorMistakes).toBe(0);
    expect(r.accuracy).toBe(100);
    expect(r.review).toHaveLength(3);
  });

  it("treats a wrong last word as attempted, not as extra", () => {
    const r = score("a b c d", "a b x");
    expect(r.review.map((w) => w.status)).toEqual(["correct", "correct", "major"]);
  });

  it("computes net WPM from mistakes and time", () => {
    const r = score("a b c d e f", "a b x d e f", { elapsedSeconds: 30 }); // 6 words in 0.5 min, 1 major
    expect(r.grossWpm).toBe(12);
    expect(r.netWpm).toBe(10);
  });

  it("fails when below target or accuracy", () => {
    expect(score("a b c d", "a x y z", { targetWpm: 1 }).passed).toBe(false);
    expect(score("a b", "a b", { targetWpm: 99 }).passed).toBe(false);
  });

  it("handles nothing typed", () => {
    expect(score("a b", "   ")).toMatchObject({
      typedWords: 0,
      accuracy: 0,
      grossWpm: 0,
      netWpm: 0,
      passed: false,
      review: [],
    });
  });

  it("scores Hindi and Bengali", () => {
    expect(score("भारत एक महान देश है।", "भारत एक महान देश है").minorMistakes).toBe(1);
    expect(score("আমার সোনার বাংলা", "আমার সোনার বাংলা").accuracy).toBe(100);
  });

  it("never returns negative net WPM", () => {
    expect(score("a b c", "x y z").netWpm).toBe(0);
  });
});
