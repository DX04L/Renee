"""Renee news-candidate runner. All logic lives in the shared News Intelligence Engine
(DX04L/shared-engines engines/news-intelligence), vendored at a pinned revision in
vendor/news_engine.py. This file only maps profile names to config files.

    python3 src/collect.py --config config/breaking-news-sources.json --stdout
    python3 src/collect.py --profile lifestyle --stdout
    python3 src/collect.py --profile weekly-events --fixtures fixtures/weekly-events --stdout

It never calls an AI or publishes news.
"""
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "vendor"))
import news_engine  # noqa: E402

PROFILES = {
    "breaking-news": ROOT / "config/breaking-news-sources.json",
    "lifestyle": ROOT / "config/lifestyle-sources.json",
    "weekly-events": ROOT / "config/weekly-events-sources.json",
}

if __name__ == "__main__":
    sys.exit(news_engine.main(default_config=PROFILES["breaking-news"], profiles=PROFILES))
