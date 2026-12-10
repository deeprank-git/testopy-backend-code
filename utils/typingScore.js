// utils/typingScore.js
//
// Exam-style typing evaluation. The typed text is aligned with the passage
// word by word (edit distance, so one skipped or wrong word doesn't shift
// everything after it). Only the part of the passage the candidate reached
// counts; the untyped rest is not a mistake.
//   correct: identical
//   minor:   same after lower-casing and removing punctuation
//   major:   wrong word, missing word (inside the typed range) or extra word
// WPM is counted in words (script-neutral for Hindi/Bengali), not 5-char units.

const round1 = (n) => Math.round(n * 10) / 10;

export const normalizeText = (text) =>
  String(text ?? "")
    .normalize("NFC")
    .replace(/[\u0966-\u096F]/g, (d) => String(d.charCodeAt(0) - 0x0966))
    .replace(/[\u09E6-\u09EF]/g, (d) => String(d.charCodeAt(0) - 0x09e6))
    .replace(/\u09A4\u09CD\u200D/g, "\u09CE")
    .replace(/[\u200B-\u200D\uFEFF]/g, "")
    .replace(/\s+/g, " ")
    .trim();

const words = (text) => (text ? text.split(" ") : []);
const loose = (w) => w.toLowerCase().replace(/[\p{P}\p{S}]/gu, "");

// Semi-global alignment: every typed word is consumed, the passage may stop
// early. Returns ops in order: { e, t } pairs (e or t may be null).
const align = (exp, typ) => {
  const n = exp.length;
  const m = typ.length;
  const W = n + 1;
  const expKeys = exp.map(loose);
  const typKeys = typ.map(loose);
  const D = new Uint32Array((m + 1) * W);
  for (let j = 0; j <= n; j++) D[j] = j;
  for (let i = 1; i <= m; i++) {
    D[i * W] = i;
    for (let j = 1; j <= n; j++) {
      const sub = D[(i - 1) * W + j - 1] + (typKeys[i - 1] === expKeys[j - 1] ? 0 : 1);
      const ins = D[(i - 1) * W + j] + 1; // extra typed word
      const del = D[i * W + j - 1] + 1; // missing passage word
      D[i * W + j] = Math.min(sub, ins, del);
    }
  }

  // Best end column: lowest cost, then the furthest passage position.
  let end = 0;
  for (let j = 1; j <= n; j++) if (D[m * W + j] <= D[m * W + end]) end = j;

  // Backtrack, preferring a match/substitution over gaps on ties.
  const ops = [];
  let i = m;
  let j = end;
  while (i > 0 || j > 0) {
    const here = D[i * W + j];
    if (i > 0 && j > 0) {
      const cost = typKeys[i - 1] === expKeys[j - 1] ? 0 : 1;
      if (here === D[(i - 1) * W + j - 1] + cost) {
        ops.push({ e: exp[j - 1], t: typ[i - 1] });
        i--;
        j--;
        continue;
      }
    }
    if (i > 0 && here === D[(i - 1) * W + j] + 1) {
      ops.push({ e: null, t: typ[i - 1] });
      i--;
      continue;
    }
    ops.push({ e: exp[j - 1], t: null });
    j--;
  }
  return ops.reverse();
};

export const scoreTyping = ({ passage, typed, elapsedSeconds, targetWpm, passAccuracy }) => {
  const typedText = normalizeText(typed);
  const exp = words(normalizeText(passage));
  const typ = words(typedText);
  const minutes = Math.max(elapsedSeconds, 1) / 60;

  const review = [];
  let correct = 0;
  let minor = 0;
  let major = 0;
  for (const { e, t } of typ.length ? align(exp, typ) : []) {
    if (e !== null && t !== null) {
      const status = e === t ? "correct" : loose(e) === loose(t) ? "minor" : "major";
      if (status === "correct") correct++;
      else if (status === "minor") minor++;
      else major++;
      review.push({ expected: e, typed: t, status });
    } else if (t === null) {
      major++;
      review.push({ expected: e, typed: "", status: "missing" });
    } else {
      major++;
      review.push({ expected: "", typed: t, status: "extra" });
    }
  }

  const judged = correct + minor + major;
  const accuracy = judged ? round1(((correct + minor / 2) / judged) * 100) : 0;
  const grossWpm = round1(typ.length / minutes);
  const netWpm = round1(Math.max(0, (typ.length - major - minor / 2) / minutes));
  const cpm = round1(Array.from(typedText).length / minutes);

  return {
    typedWords: typ.length,
    correctWords: correct,
    minorMistakes: minor,
    majorMistakes: major,
    accuracy,
    grossWpm,
    netWpm,
    cpm,
    passed: typ.length > 0 && netWpm >= targetWpm && accuracy >= passAccuracy,
    review,
  };
};
