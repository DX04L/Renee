"""One dependency-free RSS candidate collector. It never calls an AI or publishes news."""
import argparse
import hashlib
import json
import sys
import uuid
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from email.utils import parsedate_to_datetime
from pathlib import Path
from urllib.parse import urlsplit
from urllib.request import Request, urlopen
from xml.etree import ElementTree as ET

UTC = timezone.utc
MAX_BYTES = 2_000_000
ROOT = Path(__file__).resolve().parents[1]


def utcstamp(value):
    return value.astimezone(UTC).isoformat(timespec="seconds").replace("+00:00", "Z")


def timestamp(raw):
    if not raw:
        return None
    try:
        try:
            dt = parsedate_to_datetime(raw)
        except (ValueError, TypeError):
            dt = datetime.fromisoformat(raw.replace("Z", "+00:00"))
        return dt.astimezone(UTC) if dt.tzinfo else None
    except (ValueError, TypeError, OverflowError):
        return None


def clean(value):
    return " ".join((value or "").split())


def valid_url(value):
    value = clean(value)
    try:
        url = urlsplit(value)
        return value if url.scheme in {"http", "https"} and url.hostname and not url.username and not url.password else None
    except ValueError:
        return None


def key(*parts):
    return hashlib.sha256("\0".join(str(p) for p in parts).encode()).hexdigest()[:24]


def text(node, name):
    return clean(node.findtext(name))


def parse_feed(raw, source, now, max_age_hours):
    root = ET.fromstring(raw)
    channel = root.find("channel")
    if channel is None:
        raise ValueError("not an RSS channel")
    entries = []
    rejected = 0
    for item in channel.findall("item"):
        title = text(item, "title")
        link = valid_url(text(item, "link"))
        date = timestamp(text(item, "pubDate") or text(item, "{http://purl.org/dc/elements/1.1/}date"))
        if not title or not link:
            rejected += 1
            continue
        if date and (date < now - timedelta(hours=max_age_hours) or date > now + timedelta(minutes=10)):
            rejected += 1
            continue
        country, kind = source["country"], source["kind"]
        publisher = item.find("source")
        publisher_name = clean(publisher.text) if publisher is not None else ""
        publisher_url = valid_url(publisher.get("url", "")) if publisher is not None else None
        guid = text(item, "guid") or link
        row = {
            "id": key(country, kind, guid),
            "country": country, "language": source["language"], "kind": kind,
            "title": title, "candidateUrl": link, "publishedAt": utcstamp(date) if date else None,
            "publisher": publisher_name or source.get("publisher") or ("Google Trends" if kind == "trend" else None),
            "publisherUrl": publisher_url or source.get("publisherUrl"),
            "sourceId": source["id"],
            "videoStatus": "unknown",
            "verification": "candidate_only"
        }
        if kind == "trend":
            # The feed's reported bucket is not an exact count or evidence about a particular event.
            row["reportedSearchVolume"] = next((clean(ch.text) for ch in item if ch.tag.split("}")[-1] == "approx_traffic"), None)
            related = []
            for child in item:
                if child.tag.split("}")[-1] == "news_item":
                    fields = {ch.tag.split("}")[-1]: clean(ch.text) for ch in child}
                    url = valid_url(fields.get("news_item_url"))
                    if url and fields.get("news_item_title"):
                        related.append({"title": fields["news_item_title"], "url": url, "publisher": fields.get("news_item_source")})
                if len(related) == 2:
                    break
            row["relatedNews"] = related
        entries.append(row)
    # Maintain feed order, which is itself a useful relevance signal; do not pretend it is news ranking.
    unique = list({row["id"]: row for row in reversed(entries)}.values())[::-1]
    return unique[:source["limit"]], {"available": len(unique), "rejected": rejected, "truncated": len(unique) > source["limit"]}


def collect_source(source, now, max_age_hours):
    health = {"sourceId": source["id"], "country": source["country"], "kind": source["kind"]}
    try:
        req = Request(source["url"], headers={"User-Agent": "NewsIntelligenceEngine/0.1 RSS reader", "Accept": "application/rss+xml, application/xml, text/xml"})
        with urlopen(req, timeout=15) as resp:
            raw = resp.read(MAX_BYTES + 1)
        if len(raw) > MAX_BYTES:
            raise ValueError("feed exceeds size limit")
        rows, stats = parse_feed(raw, source, now, max_age_hours)
        health.update(stats, status="ok" if rows else "empty", count=len(rows))
        return rows, health
    except Exception as exc:
        health.update(status="failed", count=0, error=f"{type(exc).__name__}: {str(exc)[:160]}")
        return [], health


def collect_with_fallback(source, now, max_age_hours):
    rows, health = collect_source(source, now, max_age_hours)
    if rows or not source.get("fallback"):
        return rows, health
    alternate = {**source, **source["fallback"]}
    alternate.pop("fallback", None)
    rows, state = collect_source(alternate, now, max_age_hours)
    state["replaces"] = source["id"]
    state["primaryStatus"] = health["status"]
    if health.get("error"):
        state["primaryError"] = health["error"]
    return rows, state


def bundle(config, results, now, previous=None):
    previous = previous or {}
    old = {it["id"]: it for it in previous.get("items", [])}
    items, health, seen = [], [], set()
    for rows, state in results:
        health.append(state)
        for row in rows:
            if row["id"] in seen:
                continue
            seen.add(row["id"])
            prior = old.get(row["id"])
            content_hash = key(row["title"], row["publishedAt"], row.get("reportedSearchVolume"), json.dumps(row.get("relatedNews"), ensure_ascii=False, sort_keys=True))
            items.append({**row, "contentHash": content_hash,
                          "change": "new" if not prior else ("unchanged" if prior.get("contentHash") == content_hash else "updated")})
    coverage = {country: {kind: sum(1 for x in items if x["country"] == country and x["kind"] == kind) for kind in ("news", "trend")} for country in ("TW", "KR", "JP")}
    degraded = any(s["status"] != "ok" or s.get("replaces") for s in health)
    return {"schemaVersion": 1, "profile": config["profile"], "generatedAt": utcstamp(now),
            "validUntil": utcstamp(now + timedelta(minutes=90)), "candidateOnly": True,
            "degraded": degraded, "coverage": coverage, "sourceHealth": health,
            "previousRunAt": previous.get("generatedAt"), "items": items}


def compact_bundle(result):
    """A lossless candidate projection (minus internal hashes and repeated defaults)."""
    columns = ["country", "kind", "title", "publisher", "publishedAt", "candidateUrl",
               "publisherUrl", "change", "reportedSearchVolume", "relatedNews"]
    return {k: result[k] for k in ("schemaVersion", "profile", "generatedAt", "validUntil",
                                    "candidateOnly", "degraded", "coverage", "sourceHealth",
                                    "previousRunAt")} | {k: result[k] for k in ("runId", "finishedAt") if k in result} | {"columns": columns,
                                    "rows": [[item.get(col) for col in columns] for item in result["items"]]}


def write_json(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    tmp.replace(path)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--config", type=Path, default=ROOT / "config/breaking-news-sources.json")
    parser.add_argument("--out", type=Path)
    parser.add_argument("--stdout", action="store_true", help="Emit the current compact bundle only; no repo writes")
    parser.add_argument("--previous", type=Path)
    parser.add_argument("--brief-out", type=Path)
    args = parser.parse_args()
    if not (args.out or args.brief_out or args.stdout):
        parser.error("specify --stdout, --out, or --brief-out")
    config = json.loads(args.config.read_text())
    previous = json.loads(args.previous.read_text()) if args.previous and args.previous.exists() else None
    now = datetime.now(UTC)
    with ThreadPoolExecutor(max_workers=3) as pool:
        results = list(pool.map(lambda s: collect_with_fallback(s, now, config["maxAgeHours"]), config["sources"]))
    result = bundle(config, results, now, previous)
    result["runId"] = uuid.uuid4().hex
    result["finishedAt"] = utcstamp(datetime.now(UTC))
    if args.out:
        write_json(args.out, result)
    if args.brief_out:
        write_json(args.brief_out, compact_bundle(result))
    if args.stdout:
        print(json.dumps(compact_bundle(result), ensure_ascii=False, separators=(",", ":")))
    else:
        print(json.dumps({k: result[k] for k in ("generatedAt", "degraded", "coverage", "sourceHealth")}, ensure_ascii=False))
    # Fail the live smoke if any country lacks news candidates; trends failures are explicit degradation.
    return 0 if all(v["news"] > 0 for v in result["coverage"].values()) else 2


if __name__ == "__main__":
    sys.exit(main())
