"""
Save scraped GKToday articles to the MongoDB CurrentAffairs collection.

Usage:
    python gktoday_dump.py [path/to/gktoday_articles.json] [--date DD-MM-YYYY]

Reads gktoday_articles.json in this folder by default and saves the articles
dated --date (default: today). New articles are inserted as published;
saved ones are refreshed only if no admin has edited them — see
scrapers/dump_common.py.
"""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))  # scrapers/
from article_text import normalize_category  # noqa: E402
from dump_common import base_doc, main  # noqa: E402

DEFAULT_JSON = Path(__file__).parent / "gktoday_articles.json"


def build_doc(article: dict) -> dict:
    return base_doc(
        article,
        image=article.get("image_link", ""),
        # Re-normalised here too, for files written by an older scraper.
        category=normalize_category(article.get("category", ""), article.get("tags", [])),
        category_link=article.get("category_link", ""),
    )


# Older versions of the scraper stored GKToday's site-wide heading as the
# category of every article. Scraped articles (no createdBy) still carrying it
# are moved to "General"; anything an admin wrote is left alone.
OLD_SITE_CATEGORY = {"$regex": r"^Current Affairs Today\b", "$options": "i"}


def fix_old_categories(collection) -> str:
    res = collection.update_many(
        {"category": OLD_SITE_CATEGORY, "createdBy": None},
        {"$set": {"category": "General"}},
    )
    return f"[OK] Moved {res.modified_count} older article(s) from the site-wide heading to 'General'." if res.modified_count else ""


if __name__ == "__main__":
    main(DEFAULT_JSON, build_doc, "GKToday", fix_old_categories)
