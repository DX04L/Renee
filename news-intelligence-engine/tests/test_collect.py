"""Renee profile tests. Offline: synthetic fixtures in fixtures/<profile>/, fixed clock.
Engine internals are tested in DX04L/shared-engines engines/news-intelligence."""
import hashlib
import json
import subprocess
import sys
import unittest
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "vendor"))
import news_engine as ne  # noqa: E402

NOW = datetime(2026, 12, 29, 5, tzinfo=timezone.utc)
PROFILES = {
    "breaking-news": ROOT / "config/breaking-news-sources.json",
    "lifestyle": ROOT / "config/lifestyle-sources.json",
    "weekly-events": ROOT / "config/weekly-events-sources.json",
}
V0_COLUMNS = ["country", "kind", "title", "publisher", "publishedAt", "candidateUrl",
              "publisherUrl", "change", "reportedSearchVolume", "relatedNews"]


def load(profile):
    return json.loads(PROFILES[profile].read_text(encoding="utf-8"))


def fixture_run(profile, **overrides):
    return ne.run({**load(profile), **overrides}, fetch=ne.fixture_fetcher(ROOT / "fixtures" / profile), now=NOW)


def rows_of(result, config):
    brief = ne.compact_bundle(result, config.get("columns"))
    return [dict(zip(brief["columns"], r)) for r in brief["rows"]], brief


class VendoredEngineTest(unittest.TestCase):
    def test_vendored_copy_matches_lock(self):
        lock = json.loads((ROOT / "vendor/shared-engines-lock.json").read_text())
        for entry in lock["files"].values():
            raw = (ROOT / entry["vendoredAs"]).read_bytes()
            blob = hashlib.sha1(b"blob " + str(len(raw)).encode() + b"\0" + raw).hexdigest()
            self.assertEqual(blob, entry["gitBlobSha1"], "vendored engine drifted from lock")
        self.assertEqual(len(lock["revision"]), 40)


class ConfigTest(unittest.TestCase):
    def test_all_profiles_valid_and_fixture_complete(self):
        for name in PROFILES:
            config = load(name)
            self.assertEqual(ne.validate_config(config), [], name)
            self.assertEqual(config["profile"], name)
            for source in config["sources"]:
                self.assertTrue((ROOT / "fixtures" / name / f"{source['id']}.xml").exists(), source["id"])

    def test_cli_check_config(self):
        for name in PROFILES:
            proc = subprocess.run([sys.executable, str(ROOT / "src/collect.py"), "--profile", name, "--check-config"],
                                  capture_output=True, text=True, timeout=30)
            self.assertEqual(proc.returncode, 0, proc.stdout + proc.stderr)

    def test_legacy_command_still_works_offline(self):
        proc = subprocess.run([sys.executable, str(ROOT / "src/collect.py"), "--config",
                               str(ROOT / "config/breaking-news-sources.json"), "--fixtures",
                               str(ROOT / "fixtures/breaking-news"), "--stdout"],
                              capture_output=True, text=True, timeout=30)
        out = json.loads(proc.stdout)
        self.assertTrue(out["fixtureMode"])
        self.assertEqual(out["columns"], V0_COLUMNS)


class BreakingNewsTest(unittest.TestCase):
    def test_contract_unchanged_for_gpt(self):
        config = load("breaking-news")
        result = fixture_run("breaking-news")
        rows, brief = rows_of(result, config)
        self.assertTrue(result["acceptance"]["pass"], result["acceptance"])
        self.assertEqual(brief["columns"], V0_COLUMNS)
        for key in ("schemaVersion", "profile", "generatedAt", "validUntil", "candidateOnly", "degraded",
                    "coverage", "sourceHealth", "runId", "finishedAt"):
            self.assertIn(key, brief)
        self.assertEqual(brief["schemaVersion"], 1)
        self.assertTrue(brief["candidateOnly"])
        self.assertTrue(brief["fixtureMode"])
        self.assertEqual(set(brief["coverage"]), {"TW", "KR", "JP"})
        self.assertFalse(brief["degraded"])

    def test_publisher_suffix_and_cross_outlet_dedup(self):
        rows, _ = rows_of(fixture_run("breaking-news"), load("breaking-news"))
        jp = [r for r in rows if r["country"] == "JP" and r["kind"] == "news"]
        self.assertEqual(len(jp), 2)  # same headline from two outlets collapses to one
        self.assertFalse(any(r["title"].endswith("例示メディアA") for r in jp))
        trends = [r for r in rows if r["kind"] == "trend"]
        self.assertEqual(len(trends), 3)
        self.assertTrue(all(r["reportedSearchVolume"] for r in trends))

    def test_missing_country_fails_and_tw_fallback(self):
        config = load("breaking-news")
        fixtures = ne.fixture_fetcher(ROOT / "fixtures/breaking-news")

        def fetch(url, timeout=15, source=None):
            if source["id"] in ("tw-news", "kr-news"):
                raise OSError("HTTP Error 429")
            if source["id"] == "tw-ttv-news":
                return (ROOT / "fixtures/breaking-news/tw-news.xml").read_bytes()
            return fixtures(url, timeout, source)
        result = ne.run(config, fetch=fetch, now=NOW)
        tw = next(s for s in result["sourceHealth"] if s.get("replaces") == "tw-news")
        self.assertEqual(tw["sourceId"], "tw-ttv-news")
        self.assertTrue(result["degraded"])
        self.assertEqual(result["acceptance"]["reasons"], ["KR news 0<1"])


class LifestyleTest(unittest.TestCase):
    def test_acceptance_tags_and_entertainment_hint(self):
        config = load("lifestyle")
        result = fixture_run("lifestyle")
        self.assertTrue(result["acceptance"]["pass"], result["acceptance"])
        rows, _ = rows_of(result, config)
        self.assertGreaterEqual(sum(r["country"] == "JP" for r in rows), 4)
        self.assertGreaterEqual(sum(r["country"] == "KR" for r in rows), 4)
        self.assertGreaterEqual(sum("travel" in r["tags"] for r in rows), 2)
        self.assertGreaterEqual(sum("food" in r["tags"] for r in rows), 1)
        idol = next(r for r in rows if "アイドル" in r["title"])
        self.assertIn("excludeHint:entertainment", idol["flags"])  # flagged for GPT, not dropped
        self.assertIn("tags", result["coverage"]["JP"])

    def test_video_policy_is_configurable(self):
        self.assertEqual(load("lifestyle")["videoPolicy"], "prefer")  # current prompt; Owner may switch to "only"
        strict = fixture_run("lifestyle", videoPolicy="only")
        self.assertEqual(len(strict["items"]), len(fixture_run("lifestyle")["items"]))  # never drops
        self.assertTrue(all("needsVideoCheck" in it["flags"] for it in strict["items"] if it["videoStatus"] != "video"))


class WeeklyEventsTest(unittest.TestCase):
    def test_acceptance_date_hints_and_people(self):
        config = load("weekly-events")
        result = fixture_run("weekly-events")
        self.assertTrue(result["acceptance"]["pass"], result["acceptance"])
        rows, _ = rows_of(result, config)

        def hint(word):
            return next(r["dateHints"] for r in rows if word in r["title"])
        self.assertEqual(hint("산천어"), ["2027-01-03"])
        self.assertEqual(hint("Golden awards"), ["2027-01-04"])
        self.assertEqual(hint("オートサロン"), [])  # Jan 9: outside the 7-day window
        self.assertEqual(hint("CES"), [])            # Jan 6: outside the 7-day window
        self.assertGreaterEqual(sum("people" in r["tags"] for r in rows), 3)
        self.assertIn("techSpectacle", next(r for r in rows if "robot" in r["title"])["tags"])


if __name__ == "__main__":
    unittest.main()
