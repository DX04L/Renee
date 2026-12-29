import sys
import unittest
from unittest.mock import patch
from datetime import datetime, timezone
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))
from collect import bundle, collect_with_fallback, compact_bundle, parse_feed

NOW = datetime(2026, 12, 29, 5, tzinfo=timezone.utc)
SRC = {"id":"tw-news", "country":"TW", "language":"zh-TW", "kind":"news", "limit":12}
RSS = b"""<rss><channel>
<item><title>Candidate</title><link>https://example.com/a</link><guid>abc</guid><pubDate>Tue, 29 Dec 2026 04:00:00 GMT</pubDate><source url="https://example.com">Example</source></item>
<item><title>Candidate</title><link>https://example.com/a</link><guid>abc</guid><pubDate>Tue, 29 Dec 2026 04:00:00 GMT</pubDate></item>
<item><title>Stale</title><link>https://example.com/b</link><pubDate>Sat, 26 Dec 2026 00:00:00 GMT</pubDate></item>
<item><title>Bad URL</title><link>javascript:foo</link></item>
</channel></rss>"""

class CollectorTest(unittest.TestCase):
    def test_date_and_dedup(self):
        rows, stats = parse_feed(RSS, SRC, NOW, 24)
        self.assertEqual(len(rows), 1)
        self.assertEqual(stats["rejected"], 2)
        self.assertEqual(rows[0]["publishedAt"], "2026-12-29T04:00:00Z")
        self.assertEqual(rows[0]["verification"], "candidate_only")
        self.assertEqual(rows[0]["videoStatus"], "unknown")
    def test_delta_and_partial(self):
        rows, _ = parse_feed(RSS, SRC, NOW, 24)
        config = {"profile":"breaking-news"}
        prior = bundle(config, [(rows, {"status":"ok"})], NOW)
        self.assertEqual(prior["items"][0]["change"], "new")
        later = bundle(config, [(rows, {"status":"ok"}), ([], {"status":"failed"})], NOW, prior)
        self.assertEqual(later["items"][0]["change"], "unchanged")
        self.assertTrue(later["degraded"])
        self.assertEqual(later["coverage"]["JP"]["news"], 0)
        brief = compact_bundle(later)
        self.assertEqual(len(brief["rows"]), len(later["items"]))
        row = dict(zip(brief["columns"], brief["rows"][0]))
        self.assertEqual(row["candidateUrl"], rows[0]["candidateUrl"])
        self.assertEqual(row["change"], "unchanged")
    def test_alternate_after_source_failure(self):
        source = dict(SRC, fallback={"id": "tw-ttv-news", "url": "https://example.com/rss"})
        rows, _ = parse_feed(RSS, SRC, NOW, 24)
        with patch("collect.collect_source", side_effect=[
            ([], {"status": "failed", "error": "429"}),
            (rows, {"status": "ok", "sourceId": "tw-ttv-news"})
        ]) as fetch:
            result, state = collect_with_fallback(source, NOW, 24)
        self.assertEqual(fetch.call_count, 2)
        self.assertEqual(result, rows)
        self.assertEqual(state["replaces"], SRC["id"])
        self.assertTrue(bundle({"profile": "breaking-news"}, [(result, state)], NOW)["degraded"])
    def test_trend_metadata(self):
        source = dict(SRC, kind="trend", id="tw-trends")
        xml = b'<rss xmlns:h="http://example.com/namespace"><channel><item><title>Topic</title><link>https://example.com/trend</link><h:approx_traffic>1000+</h:approx_traffic><h:news_item><h:news_item_title>Related</h:news_item_title><h:news_item_url>https://example.com/story</h:news_item_url></h:news_item></item></channel></rss>'
        rows, _ = parse_feed(xml, source, NOW, 24)
        self.assertEqual(rows[0]["reportedSearchVolume"], "1000+")
        self.assertEqual(rows[0]["relatedNews"][0]["url"], "https://example.com/story")
        self.assertIsNone(rows[0]["publishedAt"])
if __name__ == "__main__":
    unittest.main()
