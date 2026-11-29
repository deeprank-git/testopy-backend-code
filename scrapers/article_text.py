"""
Shared by the Drishti and GKToday scrapers: turns an article's HTML into the
plain-text format CurrentAffairs.content uses, and tidies categories.

Content format (the frontend's src/lib/article-content.ts reads the same):
    ## Heading
    A paragraph, on one line.
    - A bullet point
      - A nested bullet (two spaces per level)
    | Header cell | Header cell |
    | Cell | Cell |
Blocks are separated by a blank line; bullets and table rows of one block are
on consecutive lines. Text stays whole: inline links, bold and <sup> don't
split sentences ("26 th" -> "26th", "India , 16th" -> "India, 16th").
"""

from __future__ import annotations

import copy
import hashlib
import re

from bs4 import NavigableString, Tag

HEADINGS = {"h1", "h2", "h3", "h4", "h5", "h6"}
LISTS = {"ul", "ol"}
SKIP = {"script", "style", "noscript", "iframe", "form", "button", "img", "svg", "br", "hr", "input"}


def inline_text(el: Tag | NavigableString) -> str:
    """One element's text on a single line with natural spacing."""
    text = el.get_text(" ", strip=True) if isinstance(el, Tag) else str(el)
    text = text.replace("\xa0", " ")
    text = re.sub(r"\s+", " ", text)
    text = re.sub(r"\s+([,.;:!?)\]%’”])", r"\1", text)  # "India , 16th" -> "India, 16th"
    text = re.sub(r"([(\[‘“])\s+", r"\1", text)  # "( DBT )" -> "(DBT)"
    text = re.sub(r"\b(\d+) (st|nd|rd|th)\b", r"\1\2", text)  # "26 th" -> "26th"
    text = re.sub(r"\s+'s\b", "'s", text)
    return text.strip()


def _list_lines(list_el: Tag, level: int = 0) -> list[str]:
    lines: list[str] = []
    for li in list_el.find_all("li", recursive=False):
        nested = [c for c in li.children if isinstance(c, Tag) and c.name in LISTS]
        # The item's own text, without its nested lists (on a copy: the page
        # itself must stay unchanged for the other extractors).
        own = copy.copy(li)
        for n in [c for c in own.children if isinstance(c, Tag) and c.name in LISTS]:
            n.extract()
        text = inline_text(own)
        if text:
            lines.append(f"{'  ' * level}- {text}")
        for n in nested:
            lines.extend(_list_lines(n, level + 1))
    return lines


def _table_lines(table: Tag) -> list[str]:
    lines = []
    for tr in table.find_all("tr"):
        cells = [inline_text(c).replace("|", "/") for c in tr.find_all(["th", "td"], recursive=False)]
        if any(cells):
            lines.append("| " + " | ".join(cells) + " |")
    return lines


def blocks_from(elements, skip=lambda el: False) -> list[str]:
    """Blocks (strings) from a sequence of sibling elements, recursing into
    plain container divs/sections."""
    blocks: list[str] = []
    for el in elements:
        if isinstance(el, NavigableString):
            # Plain text between blocks; comments, CDATA etc. are subclasses.
            if type(el) is NavigableString and inline_text(el):
                blocks.append(inline_text(el))
            continue
        if not isinstance(el, Tag) or el.name in SKIP or skip(el):
            continue
        if el.name in HEADINGS:
            text = inline_text(el)
            if text:
                blocks.append(f"## {text}")
        elif el.name in LISTS:
            lines = _list_lines(el)
            if lines:
                blocks.append("\n".join(lines))
        elif el.name == "table":
            lines = _table_lines(el)
            # A one-cell table is just a highlighted box: show it as text.
            if len(lines) == 1 and lines[0].count("|") == 2:
                blocks.append(lines[0].strip("| ").strip())
            elif lines:
                blocks.append("\n".join(lines))
        elif el.name in {"div", "section", "article", "main", "aside", "figure", "details"} and el.find(
            ["p", "ul", "ol", "table", "div", "h2", "h3", "h4", "h5", "h6", "blockquote"]
        ):
            blocks.extend(blocks_from(el.children, skip))
        else:
            text = inline_text(el)
            if text:
                blocks.append(text)
    return blocks


def join_blocks(blocks: list[str]) -> str:
    out: list[str] = []
    for b in blocks:
        b = b.strip()
        if b and (not out or out[-1] != b):  # drop repeats (nested duplicates)
            out.append(b)
    return "\n\n".join(out)


def content_hash(title: str, content: str, image: str) -> str:
    """Fingerprint of what the scraper saved, so a later run can tell whether
    an admin has edited the article since (see the dumps)."""
    return hashlib.sha1("\x1f".join([title or "", content or "", image or ""]).encode("utf-8")).hexdigest()


# Our current-affairs categories (the filter tabs on the site). Source names
# that mean the same thing are mapped onto them; anything else keeps its own
# name, and nothing usable becomes "General".
CATEGORY_MAP = [
    (re.compile(r"science|technology|\bspace\b", re.I), "Science & Tech"),
    (re.compile(r"international|world|foreign|bilateral", re.I), "International"),
    (re.compile(r"econom|business|banking|finance", re.I), "Economy"),
    (re.compile(r"sport", re.I), "Sports"),
    (re.compile(r"environment|biodiversity|ecology|conservation|climate", re.I), "Environment"),
    (re.compile(r"defen[cs]e|security", re.I), "Defence"),
    (re.compile(r"polity|constitution|legal|governance|government polic", re.I), "Polity & Governance"),
    (re.compile(r"\bart\b|culture|history|heritage", re.I), "Art & Culture"),
]
GENERIC_CATEGORY = re.compile(r"^(current affairs|latest|today|news|general|uncategori[sz]ed)\b", re.I)


def normalize_category(source_category: str = "", tags: list[str] | None = None) -> str:
    """Our category for an article: the source's own category mapped to our
    names (or kept as is if nothing matches), else the first tag that maps,
    else "General"."""

    def clean(raw: str) -> str:
        name = re.sub(r"\s*current affairs\s*$", "", (raw or "").strip(), flags=re.I).strip()
        if not name or GENERIC_CATEGORY.search(name) or re.match(r"^gs paper", name, re.I):
            return ""
        return name

    def mapped(name: str) -> str:
        return next((ours for pattern, ours in CATEGORY_MAP if pattern.search(name)), "")

    source = clean(source_category)
    if source:
        return mapped(source) or source
    for tag in tags or []:
        name = clean(tag)
        if name and mapped(name):
            return mapped(name)
    return "General"
