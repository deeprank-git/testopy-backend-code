// utils/typingScore.js
//
// Exam-style typing evaluation. The typed text is aligned with the passage
// word by word (edit distance, so one skipped or wrong word doesn't shift
// everything after it). Only the part of the passage the candidate reached
// counts; the untyped rest is not a mistake.
//   correct: identical
//   minor:   same after lower-casing and removing punctuation
//   major:   wrong word, missing word (inside the typed range) or extra word
// Half mistakes as in SSC-style rules (counted as minor): spacing errors
// (two words run together, one word split), two words swapped, a word typed
// twice.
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
// early. Returns ops in order: { e, t } word indices (e or t may be null).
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
      const sub =
        D[(i - 1) * W + j - 1] + (typKeys[i - 1] === expKeys[j - 1] ? 0 : 1);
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
        ops.push({ e: j - 1, t: i - 1 });
        i--;
        j--;
        continue;
      }
    }
    if (i > 0 && here === D[(i - 1) * W + j] + 1) {
      ops.push({ e: null, t: i - 1 });
      i--;
      continue;
    }
    ops.push({ e: j - 1, t: null });
    j--;
  }
  return ops.reverse();
};

// Turn alignment ops into judged items, folding the half-mistake patterns
// (each covers two ops) into one minor item. Same code as the frontend's
// liveStats (src/lib/typing/engine.ts).
export const classifyOps = (ops, exp, typ) => {
  const items = [];
  const L = (w) => loose(w ?? "");
  const same = (x, y) => x !== "" && x === y;
  for (let k = 0; k < ops.length; k++) {
    const a = ops[k];
    const b = ops[k + 1];
    if (b) {
      const es = [a.e, b.e].filter((x) => x !== null);
      const ts = [a.t, b.t].filter((x) => x !== null);
      const pair = (note) => {
        items.push({ e: es, t: ts, status: "minor", note });
        k++;
      };
      // Two passage words typed as one: "ofIndia".
      if (
        es.length === 2 &&
        ts.length === 1 &&
        same(L(typ[ts[0]]), L(exp[es[0]]) + L(exp[es[1]]))
      ) {
        pair("spacing");
        continue;
      }
      // One passage word typed as two: "Consti tution".
      if (
        es.length === 1 &&
        ts.length === 2 &&
        same(L(typ[ts[0]]) + L(typ[ts[1]]), L(exp[es[0]]))
      ) {
        pair("spacing");
        continue;
      }
      // Two neighbouring words swapped: "India of".
      if (
        a.e !== null &&
        a.t !== null &&
        b.e !== null &&
        b.t !== null &&
        L(exp[a.e]) !== L(exp[b.e]) &&
        same(L(typ[a.t]), L(exp[b.e])) &&
        same(L(typ[b.t]), L(exp[a.e]))
      ) {
        pair("transposed");
        continue;
      }
    }
    // A word typed twice: "of of".
    if (
      a.e === null &&
      a.t !== null &&
      (same(L(typ[a.t]), L(typ[a.t - 1])) || same(L(typ[a.t]), L(typ[a.t + 1])))
    ) {
      items.push({ e: [], t: [a.t], status: "minor", note: "repeated" });
      continue;
    }
    const es = a.e === null ? [] : [a.e];
    const ts = a.t === null ? [] : [a.t];
    let status;
    if (a.e !== null && a.t !== null) {
      const ew = exp[a.e];
      const tw = typ[a.t];
      status =
        ew === tw ? "correct" : loose(ew) === loose(tw) ? "minor" : "major";
    } else status = a.t === null ? "missing" : "extra";
    items.push({ e: es, t: ts, status });
  }
  return items;
};

export const scoreTyping = ({
  passage,
  typed,
  elapsedSeconds,
  targetWpm,
  passAccuracy,
}) => {
  const typedText = normalizeText(typed);
  const exp = words(normalizeText(passage));
  const typ = words(typedText);
  const minutes = Math.max(elapsedSeconds, 1) / 60;

  const review = [];
  let correct = 0;
  let minor = 0;
  let major = 0;
  for (const item of typ.length ? classifyOps(align(exp, typ), exp, typ) : []) {
    if (item.status === "correct") correct++;
    else if (item.status === "minor") minor++;
    else major++;
    review.push({
      expected: item.e.map((i) => exp[i]).join(" "),
      typed: item.t.map((i) => typ[i]).join(" "),
      status: item.status,
      ...(item.note ? { note: item.note } : {}),
    });
  }

  const judged = correct + minor + major;
  const accuracy = judged ? round1(((correct + minor / 2) / judged) * 100) : 0;
  const grossWpm = round1(typ.length / minutes);
  const netWpm = round1(
    Math.max(0, (typ.length - major - minor / 2) / minutes),
  );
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
