"""PDF helpers for scripts/importPapers.js (needs: pip install pymupdf).

  pdf_tools.py split <book.pdf>
      Finds where each shift's paper starts. Prints JSON:
      {"pages": n, "papers": [{"exam", "date", "shift", "from", "to"}], "problems": [...]}
  pdf_tools.py extract <book.pdf> <ranges.json>
      ranges.json = [{"from", "to", "out"}]: writes each page range as its own PDF.
      Prints a JSON list with each one's printed answer key: {"1": "A", ...}
  pdf_tools.py crop <paper.pdf> <outDir> <n> [<n> ...]
      Saves question n (text, figure and options) as <outDir>/q<n>.png.
      Prints JSON: {"saved": [n], "missing": [n]}

Page numbers are 1-based and inclusive.
"""

import json
import re
import sys
from datetime import date
from pathlib import Path

import pymupdf

MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"]
# Matched with all spaces removed: "09/09/2024 ( 1 st Shift )". The year may be misprinted ("022").
NUMERIC = re.compile(r"(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})[^\w]{0,3}(\d)(?:st|nd|rd|th)Shift", re.I)
# "30 September 2026 - Shift 2"
WORDY = re.compile(r"\b(\d{1,2}) (" + "|".join(MONTHS) + r")[a-z]*,? (\d{4})\W{1,4}Shift[ -]?(\d)", re.I)
EXAM = re.compile(r"\b((?:SSC|IBPS|SBI|RRB) [A-Z][A-Za-z ]*?) ?(20\d\d)")
# Text-direction marks and other invisible characters the books are full of.
INVISIBLE = re.compile("[\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]")
# Header and footer strips, as fractions of the page height.
TOP, BOTTOM = 0.0275, 0.967


def squash(text):
    return re.sub(r"\s+", "", INVISIBLE.sub("", text))


def tidy(text):
    return re.sub(r"\s+", " ", INVISIBLE.sub("", text))


def shift_marks(text):
    """Every (date or None if impossible, shift) printed in the text, in order."""
    found = []
    flat = squash(text)
    for m in NUMERIC.finditer(flat):
        found.append((m.start(), int(m[3]), int(m[2]), int(m[1]), int(m[4])))
    for m in WORDY.finditer(tidy(text)):
        found.append((m.start(), int(m[3]), MONTHS.index(m[2].lower()) + 1, int(m[1]), int(m[4])))
    out = []
    for _, y, mo, d, shift in sorted(found):
        try:
            mark = (date(y, mo, d).isoformat(), shift) if y > 1999 else (None, shift)
        except ValueError:
            mark = (None, shift)
        if mark not in out:
            out.append(mark)
    return out


def split(path):
    doc = pymupdf.open(path)
    index, starts, problems = [], [], []
    for i, page in enumerate(doc):
        marks = shift_marks(page.get_text())
        if len(marks) > 2:  # an index page
            index += [m for m in marks if m[0] and m not in index]
        elif marks:
            head = page.get_text(clip=pymupdf.Rect(0, 0, page.rect.width, page.rect.height * 0.2))
            at_top = bool(shift_marks(head))
            # On a page's top the paper's title; further down only a new paper
            # if its first question follows, else just a mention.
            if at_top or re.search(r"Q\.?1\.", squash(page.get_text())):
                exam = EXAM.search(tidy(head))
                starts.append({"mark": marks[0], "page": i + 1, "top": at_top,
                               "exam": f"{exam[1]} {exam[2]}" if exam else None})

    # Books that repeat the shift on every page: only its first page starts it.
    starts = [s for n, s in enumerate(starts) if n == 0 or s["mark"][0] is None or s["mark"] != starts[n - 1]["mark"]]

    # A date misprinted on the page ("20/70/2023") is the one the index has left over.
    seen = {s["mark"] for s in starts}
    left = [m for m in index if m not in seen]
    for s in starts:
        if s["mark"][0] is None:
            fits = [m for m in left if m[1] == s["mark"][1]]
            if len(fits) == 1:
                s["mark"] = fits[0]
                left.remove(fits[0])
            else:
                problems.append(f"page {s['page']}: the printed exam date is not a real date")

    papers = {}
    for n, s in enumerate(starts):
        nxt = starts[n + 1] if n + 1 < len(starts) else None
        end = len(doc) if nxt is None else nxt["page"] - 1 if nxt["top"] else nxt["page"]
        if s["mark"][0] is None:
            continue
        if s["mark"] in papers:
            problems.append(f"page {s['page']}: {s['mark'][0]} shift {s['mark'][1]} appears twice; kept the first")
            continue
        papers[s["mark"]] = {"exam": s["exam"], "date": s["mark"][0], "shift": s["mark"][1],
                             "from": s["page"], "to": max(end, s["page"])}
    for d, sh in left:
        problems.append(f"the index lists {d} shift {sh}, but its first page was not found")
    papers = list(papers.values())
    sizes = sorted(p["to"] - p["from"] + 1 for p in papers)
    for p in papers:
        size = p["to"] - p["from"] + 1
        if len(papers) > 4 and size > 1.6 * sizes[len(sizes) // 2]:
            problems.append(f"{p['date']} shift {p['shift']} spans {size} pages; it may contain a second paper")
    return {"pages": len(doc), "papers": papers, "problems": problems}


def answer_key(doc):
    """The table printed under "Answer Key", up to the first solution. {} if there is none."""
    text = squash("".join(page.get_text() for page in doc))
    at = re.search(r"AnswerKey", text, re.I)
    if not at:
        return {}
    table = re.split(r"Sol\.?1\.", text[at.end():], maxsplit=1)[0]
    key = {}
    for n, letter in re.findall(r"(?<!\d)(\d{1,3})\.\(([a-e])\)", table):
        key.setdefault(n, letter.upper())
    return key


def extract(path, ranges):
    src = pymupdf.open(path)
    keys = []
    for r in ranges:
        out = pymupdf.open()
        out.insert_pdf(src, from_page=r["from"] - 1, to_page=r["to"] - 1)
        Path(r["out"]).parent.mkdir(parents=True, exist_ok=True)
        out.save(r["out"], garbage=3, deflate=True)
        keys.append(answer_key(out))
        out.close()
    return keys


def question_marks(doc):
    """[(page, x, y, question number or None for a heading)] for the question part of the paper."""
    marks, headings, sizes = [], [], []
    for pno, page in enumerate(doc):
        h = page.rect.height
        for block in page.get_text("dict")["blocks"]:
            for line in block.get("lines", []):
                x0, y0, _, _ = line["bbox"]
                if not TOP * h < y0 < BOTTOM * h:
                    continue
                text = squash("".join(s["text"] for s in line["spans"]))
                size = max((s["size"] for s in line["spans"] if s["text"].strip()), default=0)
                m = re.match(r"Q\.?(\d{1,3})\.", text)
                if m:
                    marks.append((pno, x0, y0, int(m[1])))
                    sizes.append(size)
                elif re.match(r"(Sol\.?\d|AnswerKey|ClozeTest)", text, re.I):
                    marks.append((pno, x0, y0, None))
                elif re.match(r"(Reasoning|General|Quant|English)", text, re.I):
                    headings.append((size, (pno, x0, y0, None)))
    # Section headings are printed larger; "ENGLISH" in normal size is a table cell.
    body = sorted(sizes)[len(sizes) // 2] if sizes else 0
    return marks + [m for size, m in headings if size > body * 1.1]


def crop(path, out_dir, numbers):
    doc = pymupdf.open(path)
    marks = question_marks(doc)
    # Column left edges: where the question numbers line up.
    lefts = []
    for x in sorted(m[1] for m in marks if m[3] is not None):
        if not lefts or x - lefts[-1][-1] > 40:
            lefts.append([x])
        lefts[-1].append(x)
    lefts = [min(c) for c in lefts if len(c) > 3]
    if not lefts:
        return {"saved": [], "missing": numbers}
    col_of = lambda x: max([i for i, l in enumerate(lefts) if x >= l - 6], default=0)
    marks = sorted((p, col_of(x), y, n) for p, x, y, n in marks)

    Path(out_dir).mkdir(parents=True, exist_ok=True)
    saved = []
    for n in numbers:
        at = next((i for i, m in enumerate(marks) if m[3] == n), None)
        if at is None or at + 1 >= len(marks):
            continue
        (p, c, y, _), end = marks[at], marks[at + 1]
        if end[3] not in (None, n + 1):
            continue  # the next question's number wasn't recognised: the crop would run on into it
        pieces = []  # the question may run on into the next column or page
        while (p, c) <= (end[0], end[1]) and len(pieces) < 4:
            r = doc[p].rect
            right = lefts[c + 1] - 12 if c + 1 < len(lefts) else r.width - lefts[0] + 6
            bottom = end[2] - 2 if (p, c) == (end[0], end[1]) else r.height * BOTTOM
            box = pymupdf.Rect(lefts[c] - 4, y - 2, right, bottom)
            if box.height > 8:
                pieces.append((p, box))
            p, c = (p, c + 1) if c + 1 < len(lefts) else (p + 1, 0)
            if p >= len(doc):
                break
            y = doc[p].rect.height * TOP + 2
        if not pieces:
            continue
        sheet = pymupdf.open()
        page = sheet.new_page(width=max(b.width for _, b in pieces), height=sum(b.height for _, b in pieces))
        top = 0
        for pno, box in pieces:
            page.show_pdf_page(pymupdf.Rect(0, top, box.width, top + box.height), doc, pno, clip=box)
            top += box.height
        page.get_pixmap(dpi=200).save(str(Path(out_dir) / f"q{n}.png"))
        saved.append(n)
    return {"saved": saved, "missing": [n for n in numbers if n not in saved]}


if __name__ == "__main__":
    command, args = sys.argv[1], sys.argv[2:]
    if command == "split":
        print(json.dumps(split(args[0])))
    elif command == "extract":
        print(json.dumps(extract(args[0], json.loads(Path(args[1]).read_text(encoding="utf-8")))))
    elif command == "crop":
        print(json.dumps(crop(args[0], args[1], [int(n) for n in args[2:]])))
    else:
        sys.exit(f"Unknown command: {command}")
