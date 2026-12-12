"""Reference implementation for LangBlue Discover Search v2.

GitHub Pages cannot execute Python. This dependency-free module mirrors the
production Edge Function's multi-pass retrieval, transparent ranking and
deduplication logic so it can be tested locally.
"""
from __future__ import annotations

import argparse
import html
import re
import urllib.parse
import urllib.request
import unicodedata
import xml.etree.ElementTree as ET
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from typing import Iterable

PUBLISHERS = (
    {"name": "Axios", "domain": "axios.com"},
    {"name": "CNN", "domain": "cnn.com"},
    {"name": "GB News", "domain": "gbnews.com"},
    {"name": "Novara Media", "domain": "novaramedia.com"},
    {"name": "Newsweek", "domain": "newsweek.com"},
    {"name": "The Economist", "domain": "economist.com"},
    {"name": "Bloomberg", "domain": "bloomberg.com"},
    {"name": "CNA", "domain": "channelnewsasia.com"},
    {"name": "CGTN", "domain": "cgtn.com"},
    {"name": "China Times", "domain": "chinatimes.com"},
    {"name": "United Daily News", "domain": "udn.com"},
    {"name": "Commercial Times", "domain": "ctee.com.tw"},
)
TRACKING_KEYS = {"fbclid", "gclid", "mc_cid", "mc_eid"}


def query_variants(query: str) -> list[str]:
    """Return a precise phrase query and a broader token query."""
    clean = " ".join(query.split())[:180]
    if len(clean) < 2:
        raise ValueError("A search query of at least two characters is required")
    variants = [f'"{clean}"'] if " " in clean else [clean]
    if " " in clean:
        variants.append(clean)
    return list(dict.fromkeys(variants))


def build_feed_url(query: str, domain: str, language: str = "en") -> str:
    """Build a publisher-scoped Google News RSS request."""
    clean_query = " ".join(query.split())[:180]
    if not clean_query:
        raise ValueError("A search query is required")
    if domain not in {item["domain"] for item in PUBLISHERS}:
        raise ValueError("Unknown publisher")
    locale = ("fa", "DE", "DE:fa") if language == "fa" else ("en-US", "US", "US:en")
    params = urllib.parse.urlencode({
        "q": f"site:{domain} {clean_query}",
        "hl": locale[0], "gl": locale[1], "ceid": locale[2],
    })
    return "https://news.google.com/rss/search?" + params


def _text(node: ET.Element | None, name: str) -> str:
    if node is None:
        return ""
    found = node.find(name)
    if found is None:
        return ""
    value = "".join(found.itertext()).strip()
    value = re.sub(r"<[^>]*>", " ", value)
    return re.sub(r"\s+", " ", html.unescape(value)).strip()


def parse_rss(xml_text: str, publisher: dict) -> list[dict]:
    """Parse RSS 2.0 items into safe, presentation-ready feed records."""
    try:
        root = ET.fromstring(xml_text)
    except ET.ParseError:
        return []
    channel = root.find("channel")
    if channel is None:
        return []
    results = []
    for item in channel.findall("item"):
        title, link = _text(item, "title"), _text(item, "link")
        if not title or not link:
            continue
        try:
            parsed = urllib.parse.urlparse(link)
            if parsed.scheme not in {"https", "http"} or not parsed.hostname:
                continue
        except ValueError:
            continue
        published = _text(item, "pubDate")
        try:
            date = parsedate_to_datetime(published).astimezone(timezone.utc).isoformat()
        except (TypeError, ValueError, OverflowError):
            date = ""
        results.append({
            "title": title[:240], "summary": _text(item, "description")[:700],
            "url": link, "published_at": date,
            "publisher": publisher["name"], "domain": publisher["domain"],
        })
    return results


def _normalized_text(value: str) -> str:
    value = unicodedata.normalize("NFKC", str(value or "")).casefold()
    return " ".join(re.findall(r"[^\W_]+", value, flags=re.UNICODE))


def _tokens(value: str) -> list[str]:
    return [token for token in _normalized_text(value).split() if len(token) > 1]


def canonical_url(value: str) -> str:
    """Remove fragments and common tracking parameters for duplicate detection."""
    try:
        parsed = urllib.parse.urlsplit(value)
        if parsed.scheme not in {"http", "https"} or not parsed.hostname:
            return value.strip()
        host = parsed.hostname.lower().removeprefix("www.")
        query = []
        for key, val in urllib.parse.parse_qsl(parsed.query, keep_blank_values=True):
            lower = key.lower()
            if lower.startswith("utm_") or lower in TRACKING_KEYS:
                continue
            query.append((key, val))
        return urllib.parse.urlunsplit((
            parsed.scheme.lower(), host, parsed.path.rstrip("/"),
            urllib.parse.urlencode(sorted(query)), ""
        ))
    except (TypeError, ValueError):
        return value.strip()


def relevance_score(item: dict, query: str, now: datetime | None = None) -> tuple[float, list[str]]:
    """Score lexical relevance, phrase match, freshness and summary completeness."""
    now = now or datetime.now(timezone.utc)
    terms = _tokens(query)
    query_text = _normalized_text(query)
    title = _normalized_text(item.get("title", ""))
    summary = _normalized_text(item.get("summary", ""))
    title_terms, summary_terms = set(_tokens(title)), set(_tokens(summary))
    title_coverage = sum(term in title_terms for term in terms) / len(terms) if terms else 0
    summary_coverage = sum(term in summary_terms for term in terms) / len(terms) if terms else 0
    score = title_coverage * 12.0 + summary_coverage * 4.0
    reasons = []
    if title_coverage:
        reasons.append(f"title match {title_coverage:.0%}")
    if summary_coverage:
        reasons.append(f"context match {summary_coverage:.0%}")
    if query_text and query_text in title:
        score += 4.0
        reasons.append("exact phrase in headline")
    elif query_text and query_text in summary:
        score += 1.5
        reasons.append("exact phrase in summary")

    published = item.get("published_at")
    if published:
        try:
            stamp = datetime.fromisoformat(published.replace("Z", "+00:00"))
            if stamp.tzinfo is None:
                stamp = stamp.replace(tzinfo=timezone.utc)
            age_hours = (now - stamp.astimezone(timezone.utc)).total_seconds() / 3600
            if age_hours >= 0:
                freshness = 4.5 * (2.718281828 ** (-age_hours / 72))
                score += freshness
                reasons.append("recent publication")
            else:
                score -= 2.0
        except (TypeError, ValueError):
            pass
    summary_length = len(summary)
    if summary_length >= 120:
        score += 1.0
        reasons.append("substantive summary")
    elif summary_length >= 45:
        score += 0.4
    return round(score, 4), reasons


def rank_feed(items: Iterable[dict], query: str, interest_scores: dict | None = None,
              now: datetime | None = None) -> list[dict]:
    """Deduplicate, rank with explainable signals and diversify publishers."""
    scored = []
    seen_urls: set[str] = set()
    seen_titles: set[str] = set()
    for index, original in enumerate(items):
        item = dict(original)
        url_key = canonical_url(item.get("url", ""))
        title_key = _normalized_text(item.get("title", ""))
        if (url_key and url_key in seen_urls) or (title_key and title_key in seen_titles):
            continue
        if url_key:
            seen_urls.add(url_key)
        if title_key:
            seen_titles.add(title_key)
        score, reasons = relevance_score(item, query, now)
        affinity = (interest_scores or {}).get(item.get("domain", ""), 0)
        try:
            score += min(max(float(affinity or 0), 0.0), 8.0) * 0.08
        except (TypeError, ValueError):
            pass
        item["rank_score"] = round(score, 4)
        item["rank_reasons"] = reasons
        scored.append((index, item))

    ranked = []
    previous_domain = None
    while scored:
        best_position = max(
            range(len(scored)),
            key=lambda pos: (
                scored[pos][1]["rank_score"] - (1.5 if scored[pos][1].get("domain") == previous_domain else 0),
                -scored[pos][0],
            ),
        )
        _, chosen = scored.pop(best_position)
        ranked.append(chosen)
        previous_domain = chosen.get("domain")
    return ranked


def fetch_feed(query: str, language: str = "en", per_publisher: int = 8) -> list[dict]:
    """Fetch precise and broad RSS passes for every publisher."""
    variants = query_variants(query)
    items = []
    for publisher in PUBLISHERS:
        for variant in variants:
            request = urllib.request.Request(
                build_feed_url(variant, publisher["domain"], language),
                headers={"User-Agent": "LangBlue-Discover/2.0 (RSS research reader)"},
            )
            try:
                with urllib.request.urlopen(request, timeout=7) as response:
                    xml_text = response.read(1_500_000).decode("utf-8", errors="replace")
                items.extend(parse_rss(xml_text, publisher)[:per_publisher])
            except (OSError, ValueError):
                continue
    return rank_feed(items, query)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Preview the LangBlue Discover Search feed")
    parser.add_argument("query", help="Topic or keyword to search")
    parser.add_argument("--language", choices=("en", "fa"), default="en")
    args = parser.parse_args()
    for entry in fetch_feed(args.query, args.language):
        print(f"[{entry['publisher']}] {entry['title']}\n{entry['summary']}\n{entry['url']}\n")
