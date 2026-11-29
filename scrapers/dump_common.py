"""
Shared by drishti_dump.py and gktoday_dump.py: saves one day's scraped
articles to the MongoDB CurrentAffairs collection.

Per article (matched by URL):
  - not saved yet                  -> inserted, published
  - saved, and no admin has edited it since the scraper saved it
                                   -> title, content, image, tags and category
                                      are refreshed (so scraper fixes reach
                                      already-saved articles); published,
                                      archived, views and date stay as they are
  - saved and edited by an admin   -> left exactly as it is

"Edited" is decided by importHash, a fingerprint of the title, content and
image the scraper last wrote (article_text.content_hash). Articles saved
before importHash existed match when their content is exactly what the old
scraper wrote (the article's "legacy_content").
"""

from __future__ import annotations

import json
import os
import sys
from datetime import date, datetime, timezone
from pathlib import Path

from dotenv import load_dotenv
from pymongo import MongoClient, UpdateOne

sys.path.insert(0, str(Path(__file__).resolve().parent))
from article_text import content_hash  # noqa: E402

load_dotenv(Path(__file__).parents[1] / ".env")

COLLECTION = "currentaffairs"
DATE_FORMATS = [
    "%d %b %Y",  # 28 Jul 2025
    "%d %B %Y",  # 28 July 2025
    "%B %d, %Y",  # July 28, 2025
    "%B %d %Y",  # July 28 2025
    "%Y-%m-%d",  # 2025-07-28
    "%Y-%m-%dT%H:%M:%S",  # ISO datetime
]
# What the scraper owns on an article it saved; everything else (isPublished,
# isActive, views, date, createdBy, …) is never changed by a refresh.
REFRESHED_FIELDS = ["title", "content", "image", "tags", "category", "category_link", "source", "source_link"]


def parse_date(date_str: str) -> date | None:
    if not date_str:
        return None
    for fmt in DATE_FORMATS:
        try:
            return datetime.strptime(date_str.strip(), fmt).date()
        except ValueError:
            continue
    try:
        # WordPress <time datetime>, e.g. "2026-11-28T10:20:31+05:30" (its own local day)
        return datetime.fromisoformat(date_str.strip()).date()
    except ValueError:
        return None


def base_doc(article: dict, *, image: str, category: str, category_link: str = "") -> dict:
    now = datetime.now(timezone.utc)
    parsed = parse_date(article.get("date", ""))
    doc = {
        "title": article.get("title", "").strip(),
        "content": article.get("content", "").strip(),
        "summary": "",
        "date": datetime(parsed.year, parsed.month, parsed.day, tzinfo=timezone.utc) if parsed else now,
        "category": category or "General",
        "category_link": category_link or "",
        "tags": article.get("tags", []),
        "image": image or "",
        "url": article.get("url", ""),
        "source": article.get("source", ""),
        "source_link": article.get("source_link", ""),
        "isPublished": True,
        "isActive": True,
        "updatedAt": now,
    }
    doc["importHash"] = content_hash(doc["title"], doc["content"], doc["image"])
    return doc


def unedited(existing: dict, legacy_content: str) -> bool:
    """True if the saved article is still exactly what the scraper wrote."""
    stored = existing.get("importHash")
    if stored:
        return stored == content_hash(existing.get("title", ""), existing.get("content", ""), existing.get("image", ""))
    return bool(legacy_content) and existing.get("content") == legacy_content


def dump(json_path: Path, build_doc, label: str, day: date | None = None, after=None) -> None:
    """`after(collection)`, if given, runs once the day's articles are saved
    (a source-specific clean-up) and returns a line to print, or ""."""
    day = day or date.today()
    if not json_path.exists():
        print(f"[ERROR] File not found: {json_path}")
        sys.exit(1)

    articles = json.loads(json_path.read_text(encoding="utf-8"))
    if not articles:
        print("[SKIP] No articles in file.")
        return

    day_articles = [a for a in articles if parse_date(a.get("date", "")) == day and a.get("url")]
    if not day_articles:
        print(f"[SKIP] No articles dated {day.isoformat()}. File may be from a previous run.")
        return

    mongo_url = os.getenv("mongoDB_URL")
    if not mongo_url:
        print("[ERROR] mongoDB_URL not set in .env")
        sys.exit(1)

    client = MongoClient(mongo_url)
    try:
        try:
            db = client.get_default_database()
        except Exception:
            db = client["test"]
        collection = db[COLLECTION]

        urls = [a["url"] for a in day_articles]
        existing = {
            d["url"]: d
            for d in collection.find(
                {"url": {"$in": urls}}, {"url": 1, "title": 1, "content": 1, "image": 1, "importHash": 1}
            )
        }

        ops, new, refreshed, kept = [], 0, 0, 0
        for article in day_articles:
            doc = build_doc(article)
            saved = existing.get(doc["url"])
            if saved is None:
                ops.append(
                    UpdateOne(
                        {"url": doc["url"]},
                        {"$setOnInsert": {**doc, "createdAt": doc["updatedAt"], "views": 0}},
                        upsert=True,
                    )
                )
                new += 1
            elif saved.get("importHash") != doc["importHash"] and unedited(saved, article.get("legacy_content", "")):
                fields = {k: doc[k] for k in REFRESHED_FIELDS}
                fields.update(importHash=doc["importHash"], updatedAt=doc["updatedAt"])
                # Filter on what we read, so an admin edit made meanwhile wins.
                ops.append(UpdateOne({"_id": saved["_id"], "content": saved.get("content")}, {"$set": fields}))
                refreshed += 1
            else:
                kept += 1

        if ops:
            collection.bulk_write(ops, ordered=False)
        print(
            f"[OK] {label} — {new} new article(s) saved, {refreshed} updated with the latest scrape, "
            f"{kept} left unchanged (already up to date or edited by an admin)."
        )
        if after:
            note = after(collection)
            if note:
                print(note)
    finally:
        client.close()


def main(default_json: Path, build_doc, label: str, after=None) -> None:
    import argparse

    parser = argparse.ArgumentParser(description=f"Save scraped {label} articles to MongoDB")
    parser.add_argument("path", nargs="?", type=Path, default=default_json)
    parser.add_argument("--date", default=None, help="Day to save, DD-MM-YYYY (default: today)")
    args = parser.parse_args()
    day = datetime.strptime(args.date, "%d-%m-%Y").date() if args.date else None
    dump(args.path, build_doc, label, day, after)
