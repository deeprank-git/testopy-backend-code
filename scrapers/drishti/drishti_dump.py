"""
Save scraped Drishti IAS articles to the MongoDB CurrentAffairs collection.

Usage:
    python drishti_dump.py [path/to/drishti_articles.json] [--date DD-MM-YYYY]

Reads drishti_articles.json in this folder by default and saves the articles
dated --date (default: today). New articles are inserted as published;
saved ones are refreshed only if no admin has edited them — see
scrapers/dump_common.py.
"""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))  # scrapers/
from dump_common import base_doc, main  # noqa: E402

DEFAULT_JSON = Path(__file__).parent / "drishti_articles.json"


def build_doc(article: dict) -> dict:
    return base_doc(article, image=article.get("image", ""), category=article.get("category", ""))


if __name__ == "__main__":
    main(DEFAULT_JSON, build_doc, "Drishti IAS")
