"""PDF helpers for scripts/importPapers.js (needs: pip install pymupdf).

  pdf_tools.py split <book.pdf>
      Finds where each shift's paper starts. Prints JSON:
      {"pages": n, "papers": [{"exam", "date", "shift", "from", "to"}], "problems": [...],
       "about": the PDF's title and author, and the text of its first pages}
  pdf_tools.py extract <book.pdf> <ranges.json>
      ranges.json = [{"from", "to", "out"}]: writes each page range as its own PDF.
      Prints a JSON list with each one's printed answer key: {"1": "A", ...}
  pdf_tools.py crop <paper.pdf> <outDir> <n>[:letters] [<n>[:letters] ...]
      Saves only the figure or table of question n as <outDir>/q<n>.png, without the
      printed question and options. "4:abcd" says those options are pictures too: each is
      saved as q4a.png, q4b.png, ... If they can't be told apart, q4.png shows them all.
      Prints JSON: {"saved": [n], "whole": [n], "missing": [n]}; "whole" are the ones where
      no figure could be told from the text, so the picture is the entire question.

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


def about(doc):
    """What the book says about itself: its title, author and first pages, without spaces."""
    first = [doc[i].get_text() for i in range(min(5, len(doc)))]
    return squash(" ".join([doc.metadata.get("title") or "", doc.metadata.get("author") or "", *first]))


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
    return {"pages": len(doc), "papers": papers, "problems": problems, "about": about(doc)}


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
                m = re.match(r"Q\.?(\d{1,3})(?:\.|(?=[A-Z]))", text)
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


def lines_of(page):
    """[(bbox, text, [(letter, bbox) for each "(a)" in it])] for every printed line."""
    out = []
    for block in page.get_text("rawdict")["blocks"]:
        for line in block.get("lines", []):
            chars = [c for s in line["spans"] for c in s["chars"] if squash(c["c"])]
            text = "".join(c["c"] for c in chars)
            if len(text) != len(chars) or not chars:
                continue
            labels = []
            for m in re.finditer(r"\(([a-e])\)", text):
                box = pymupdf.Rect(chars[m.start()]["bbox"])
                for c in chars[m.start():m.end()]:
                    box |= pymupdf.Rect(c["bbox"])
                labels.append((m[1], box))
            out.append((pymupdf.Rect(line["bbox"]), text, labels))
    return out


def shapes_of(page):
    """(boxes of the images, boxes of the drawn lines and shapes)"""
    drawn = []
    for g in page.get_drawings():
        if g["type"] == "f" and g["fill"] and min(g["fill"]) > 0.98:
            continue  # a white background
        r = pymupdf.Rect(g["rect"])
        drawn.append(pymupdf.Rect(r.x0 - 0.5, r.y0 - 0.5, r.x1 + 0.5, r.y1 + 0.5))
    return [pymupdf.Rect(i["bbox"]) for i in page.get_image_info()], drawn


def merge(boxes, gap):
    """Joins boxes that touch or are less than `gap` apart."""
    out = []
    for box in boxes:
        while True:
            near = [o for o in out if (o + (-gap, -gap, gap, gap)).intersects(box)]
            if not near:
                break
            for o in near:
                out.remove(o)
                box = box | o
        out.append(box)
    return out


def middle(r):
    return pymupdf.Point((r.x0 + r.x1) / 2, (r.y0 + r.y1) / 2)


def option_labels(lines, figures, left):
    """{"a": box, "b": box, ...}: where the options are printed. {} if not found."""
    found = [(l, b) for _, _, labels in lines for l, b in labels if not any(middle(b) in f for f in figures)]
    found.sort(key=lambda x: (round(x[1].y0 / 5), x[1].x0))
    for i, (letter, box) in enumerate(found):
        if letter != "a" or box.x0 > left + 12:
            continue
        out = {"a": box}
        for l, b in found[i + 1:]:
            if l not in out and l == "abcde"[len(out)]:
                out[l] = b
        if len(out) >= 4:
            return out
    return {}


def match_options(labels, figures, letters):
    """The picture(s) next to each option's label, or None unless every option has one."""
    out = {}
    first = min(b.y0 for b in labels.values())
    for f in figures:
        best = None
        for l, b in labels.items():
            overlap = min(f.y1, b.y1) - max(f.y0, b.y0)
            if overlap > 0.4 * b.height and b.x0 < f.x0 + 6:
                score = (b.x0 > f.x0 - 40, overlap, b.x0)
                if best is None or score > best[0]:
                    best = (score, l)
        if best:
            out[best[1]] = out[best[1]] | f if best[1] in out else f
        elif middle(f).y > first:
            return None  # a picture among the options that belongs to none of them
    if any(l not in out for l in letters):
        return None
    boxes = [out[l] for l in letters]
    # Neighbouring pictures may touch, but one that covers two labels is not one option.
    if any(sum(middle(b) in o for b in labels.values()) for o in boxes):
        return None
    return out


def save_picture(page, box, path, dpi, others=()):
    """Saves the part of the page, without its white border. False if it is blank.
    Where one of the `others` overlaps it from above or below, that one's edge is left out."""
    box = box & page.rect
    if box.is_empty:
        return False
    pix = page.get_pixmap(dpi=dpi, clip=box, colorspace=pymupdf.csGRAY)
    w, data, k, pad = pix.stride, pix.samples, 72 / dpi, 3
    rows = [y for y in range(pix.height) if min(data[y * w:(y + 1) * w]) < 235]

    beside = [o for o in others if min(o.x1, box.x1) - max(o.x0, box.x0) > 2]
    above = max((o.y1 for o in beside if o.y0 < box.y0 < o.y1), default=None)
    below = min((o.y0 for o in beside if o.y0 < box.y1 < o.y1), default=None)
    inked, start, stop = set(rows), 0, pix.height
    if above:
        while start in inked:
            start += 1
        start = start if box.y0 + start * k <= above + 1 else 0
    if below:
        while stop - 1 in inked:
            stop -= 1
        stop = stop if box.y0 + stop * k >= below - 1 else pix.height

    rows = [y for y in rows if start <= y < stop]
    if not rows:
        return False
    data = data[rows[0] * w:(rows[-1] + 1) * w]
    cols = [x for x in range(pix.width) if min(data[x::w]) < 235]
    ink = pymupdf.Rect(box.x0 + cols[0] * k - pad, box.y0 + rows[0] * k - pad,
                       box.x0 + (cols[-1] + 1) * k + pad, box.y0 + (rows[-1] + 1) * k + pad)
    if above:
        ink.y0 = max(ink.y0, box.y0 + start * k)
    if below:
        ink.y1 = min(ink.y1, box.y0 + stop * k)
    page.get_pixmap(dpi=dpi, clip=ink).save(str(path))
    return True


def save_figure(doc, pieces, out_dir, n, letters, cache):
    """Saves the question's pictures. Returns False if no figure could be told from the text."""
    # Everything is moved onto one sheet, on which the question is in one piece.
    margin = 10
    sheet = pymupdf.open()
    page = sheet.new_page(width=max(b.width for _, b in pieces) + 2 * margin,
                          height=sum(b.height for _, b in pieces) + 2 * margin)
    lines, images, drawn, furniture, top = [], [], [], [], margin
    for pno, box in pieces:
        page.show_pdf_page(pymupdf.Rect(margin, top, margin + box.width, top + box.height), doc, pno, clip=box)
        move = (margin - box.x0, top - box.y0, margin - box.x0, top - box.y0)
        if pno not in cache:
            cache[pno] = (lines_of(doc[pno]), *shapes_of(doc[pno]))
        page_lines, page_images, page_drawn = cache[pno]
        lines += [(r + move, t, [(l, b + move) for l, b in labels]) for r, t, labels in page_lines if middle(r) in box]
        # Not part of any question: footers and rules across the columns, and the lines between them.
        across = [r for r, _, _ in page_lines] + [r for r in page_drawn if r.height < 4]
        between = [r for r in page_drawn if r.width < 4 and r.height > doc[pno].rect.height / 2]
        furniture += [(r & box) + move for r in [x for x in across if x.width > box.width * 1.3] + between if r.intersects(box)]
        page_drawn = [r for r in page_drawn if r not in between]
        for boxes, out in ((page_images, images), (page_drawn, drawn)):
            # Wider than the column: a background or a page border.
            out += [(r & box) + move for r in boxes if r.intersects(box) and r.width < box.width * 1.3]
        top += box.height
    left = margin + 9

    big = lambda boxes: [b for b in boxes if b.width > 6 and b.height > 6]
    drawn = big(merge(drawn, 2))
    # Formulas in the running text are small pictures too: not figures.
    in_text = lambda b: b.height < 22 and any(
        r.y0 - 6 < middle(b).y < r.y1 + 6 and len(t) > 12 and not labels for r, t, labels in lines)
    figures = [b for b in big(images) + drawn if not in_text(b)]
    if not figures:
        return False

    labels = option_labels(lines, figures, left)
    options = match_options(labels, figures, letters) if labels and letters else None
    if options:
        chosen = [options[l] for l in letters]
        figures = [f for f in figures if not any(f in o for o in options.values())]
    elif labels and not letters:
        # The options are text; pictures among them are only formulas.
        first = min(b.y0 for b in labels.values())
        figures = [f for f in figures if middle(f).y < first] or figures

    # Words printed next to a figure belong to it (the "M" and "N" of a mirror);
    # full lines and the ends of paragraphs don't.
    keep = []
    if figures:
        options_from = min(b.y0 for b in labels.values()) - 4 if labels and (options or not letters) else page.rect.y1
        for r, t, own in lines:
            near = any((f + (-14, -14, 14, 14)).intersects(r) for f in figures)
            same_row = sum(len(x) for q, x, _ in lines if abs(middle(q).y - middle(r).y) < 4)
            # Text over a photo's margin is a sentence it was placed too close to.
            inside = any(middle(r) in f for f in (figures if same_row <= 12 else [f for f in figures if f in drawn]))
            if not inside and middle(r).y > options_from and r.y0 > max(f.y1 for f in figures) - 4:
                continue
            if inside or (letters and not options and own) or (near and not own and same_row <= 8 and r.x0 > left + 6):
                keep.append(r)
    for r, _, _ in lines:
        if r not in keep:
            page.draw_rect(r + (-1, 1, 1, 0.6), color=None, fill=(1, 1, 1))

    for r in furniture:
        page.draw_rect(r + (-1, -1, 1, 1), color=None, fill=(1, 1, 1))

    name = lambda suffix: Path(out_dir) / f"q{n}{suffix}.png"
    if figures:
        area = figures[0]
        for r in figures + keep:
            area = area | r
        if not save_picture(page, area, name(""), 200, chosen if options else ()):
            return False
    if options:
        for l, box in zip(letters, chosen):
            if not save_picture(page, box, name(l), 200, [o for o in chosen + figures if o is not box]):
                return False
    return True


def crop(path, out_dir, wanted):
    """wanted: {question number: letters of its picture options}"""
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
        return {"saved": [], "whole": [], "missing": list(wanted)}
    col_of = lambda x: max([i for i, l in enumerate(lefts) if x >= l - 6], default=0)
    marks = sorted((p, col_of(x), y, n) for p, x, y, n in marks)

    Path(out_dir).mkdir(parents=True, exist_ok=True)
    saved, whole, cache = [], [], {}
    for n, letters in wanted.items():
        at = next((i for i, m in enumerate(marks) if m[3] == n), None)
        if at is None or at + 1 >= len(marks):
            continue
        (p, c, y, _), end = marks[at], marks[at + 1]
        if end[3] not in (None, n + 1):
            continue  # the next question's number wasn't recognised: the crop would run on into it
        pieces = []  # the question may run on into the next column or page
        while (p, c) <= (end[0], end[1]) and len(pieces) < 4:
            r = doc[p].rect
            right = lefts[c + 1] - 9 if c + 1 < len(lefts) else r.width - lefts[0] + 13
            bottom = end[2] - 2 if (p, c) == (end[0], end[1]) else r.height * BOTTOM
            box = pymupdf.Rect(lefts[c] - 9, y - 2, right, bottom)
            if box.height > 8:
                pieces.append((p, box))
            p, c = (p, c + 1) if c + 1 < len(lefts) else (p + 1, 0)
            if p >= len(doc):
                break
            y = doc[p].rect.height * TOP + 2
        if not pieces:
            continue
        if not save_figure(doc, pieces, out_dir, n, letters, cache):
            for old in Path(out_dir).glob(f"q{n}[a-e].png"):
                old.unlink()
            sheet = pymupdf.open()
            page = sheet.new_page(width=max(b.width for _, b in pieces), height=sum(b.height for _, b in pieces))
            top = 0
            for pno, box in pieces:
                page.show_pdf_page(pymupdf.Rect(0, top, box.width, top + box.height), doc, pno, clip=box)
                top += box.height
            page.get_pixmap(dpi=200).save(str(Path(out_dir) / f"q{n}.png"))
            whole.append(n)
        saved.append(n)
    return {"saved": saved, "whole": whole, "missing": [n for n in wanted if n not in saved]}


if __name__ == "__main__":
    command, args = sys.argv[1], sys.argv[2:]
    if command == "split":
        print(json.dumps(split(args[0])))
    elif command == "extract":
        print(json.dumps(extract(args[0], json.loads(Path(args[1]).read_text(encoding="utf-8")))))
    elif command == "crop":
        print(json.dumps(crop(args[0], args[1], {int(n): l for n, _, l in (a.partition(":") for a in args[2:])})))
    else:
        sys.exit(f"Unknown command: {command}")
