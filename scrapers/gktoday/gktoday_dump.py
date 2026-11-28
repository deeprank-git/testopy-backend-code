"""
Dump GKToday scraped articles into the MongoDB CurrentAffairs collection.

Usage:
    python gktoday_dump.py [path/to/gktoday_articles.json] [--date DD-MM-YYYY]

Reads from gktoday_articles.json in the same directory by default.
Saves only articles dated --date (default: today) and skips if there are none.
Insert-only, deduplicated by article URL: articles already in the DB are left
untouched, so admin edits and archived/unpublished articles stay as they are.
"""

import json
import os
import sys
from datetime import date, datetime, timezone
from pathlib import Path

from dotenv import load_dotenv
from pymongo import MongoClient, UpdateOne

load_dotenv(Path(__file__).parents[2] / ".env")

MONGO_URL = os.getenv("mongoDB_URL")
COLLECTION = "currentaffairs"
DEFAULT_JSON = Path(__file__).parent / "gktoday_articles.json"

DATE_FORMATS = [
    "%B %d, %Y",   # July 28, 2025
    "%B %d %Y",    # July 28 2025
    "%d %b %Y",    # 28 Jul 2025
    "%d %B %Y",    # 28 July 2025
    "%Y-%m-%d",    # 2025-07-28
    "%Y-%m-%dT%H:%M:%S",  # ISO datetime
]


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


def is_on(date_str: str, day: date) -> bool:
    parsed = parse_date(date_str)
    return parsed == day if parsed else False


def build_doc(article: dict) -> dict:
    now = datetime.now(timezone.utc)
    parsed = parse_date(article.get("date", ""))
    doc_date = datetime(parsed.year, parsed.month, parsed.day, tzinfo=timezone.utc) if parsed else now
    return {
        "title": article.get("title", "").strip(),
        "content": article.get("content", "").strip(),
        "summary": "",
        "date": doc_date,
        "category": article.get("category", "General").strip() or "General",
        "category_link": article.get("category_link", ""),
        "tags": article.get("tags", []),
        "image": article.get("image_link", ""),
        "url": article.get("url", ""),
        "source": article.get("source", ""),
        "source_link": article.get("source_link", ""),
        "isPublished": True,
        "isActive": True,
        "updatedAt": now,
    }


def dump(json_path: Path, day: date | None = None) -> None:
    day = day or date.today()
    if not json_path.exists():
        print(f"[ERROR] File not found: {json_path}")
        sys.exit(1)

    articles = json.loads(json_path.read_text(encoding="utf-8"))

    if not articles:
        print("[SKIP] No articles in file.")
        return

    day_articles = [a for a in articles if is_on(a.get("date", ""), day)]
    if not day_articles:
        print(f"[SKIP] No articles dated {day.isoformat()}. File may be from a previous run.")
        return

    if not MONGO_URL:
        print("[ERROR] mongoDB_URL not set in .env")
        sys.exit(1)

    client = MongoClient(MONGO_URL)
    try:
        db = client.get_default_database()
    except Exception:
        db = client["test"]

    collection = db[COLLECTION]

    ops = []
    for article in day_articles:
        doc = build_doc(article)
        url = doc.get("url")
        if not url:
            continue
        ops.append(
            UpdateOne(
                {"url": url},
                # Insert-only: an article already saved keeps its admin edits
                # and its published/archived state.
                {"$setOnInsert": {**doc, "createdAt": doc["updatedAt"], "views": 0}},
                upsert=True,
            )
        )

    if not ops:
        print("[SKIP] No articles with a valid URL to insert.")
        return

    result = collection.bulk_write(ops, ordered=False)
    print(
        f"[OK] GKToday — {result.upserted_count} new article(s) saved, "
        f"{len(ops) - result.upserted_count} already saved (left unchanged)."
    )
    client.close()


if __name__ == "__main__":
    import argparse

    parser = argparse.ArgumentParser(description="Save scraped GKToday articles to MongoDB")
    parser.add_argument("path", nargs="?", type=Path, default=DEFAULT_JSON)
    parser.add_argument("--date", default=None, help="Day to save, DD-MM-YYYY (default: today)")
    args = parser.parse_args()
    dump(args.path, datetime.strptime(args.date, "%d-%m-%Y").date() if args.date else None)
