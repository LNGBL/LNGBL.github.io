"""Reference implementation for LangBlue's Discover Search feed.

This module is deliberately dependency-free so its parsing and ranking rules can
be tested locally and reused by a future Python service. GitHub Pages cannot
execute Python; production requests are handled by the Supabase Edge Function.
"""
from __future__ import annotations

import argparse
import html
import re
import urllib.parse
import urllib.request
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
}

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
        "hl": locale[0],
        "gl": locale[1],
        "ceid": locale[2],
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
    return re.sub(r"\\s+", " ", html.unescape(value)).strip()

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
        title = _text(item, "title")
        link = _text(item, "link")
        if not title or not link or not link.startswith(("https://", "http://")):
            continue
        description = _text(item, "description")
        published = _text(item, "pubDate")
        try:
            date = parsedate_to_datetime(published).astimezone(timezone.utc).isoformat()
        except (TypeError, ValueError, OverflowError):
            date = ""
        results.append({
            "title": title[:240],
            "summary": description[:420],
            "url": link,
            "published_at": date,
            "publisher": publisher["name"],
            "domain": publisher["domain"],
        })
    return results

def relevance_score(item: dict, query: str, interest_scores: dict | None = None,
                    now: datetime | None = None) -> float:
    """Score text relevance, recency, and optional device-local source affinity."""
    now = now or datetime.now(timezone.utc)
    terms = [term.lower() for term in re.findall(r"[^\\W_]+", query, flags=re.UNICODE)
             if len(term) > 1]
    haystack = (item.get("title", "") + " " + item.get("summary", "")).lower()
    if terms:
        score = sum(1 for term in terms if term in haystack) / len(terms) * 10
    else:
        score = 0.0
    published = item.get("published_at")
    if published:
        try:
            age_hours = max(0.0, (now - datetime.fromisoformat(published.replace("Z", "+00:00"))).total_seconds() / 3600)
            score += max(0.0, 4.0 - age_hours / 24)
        except (TypeError, ValueError):
            pass
    affinity = (interest_scores or {}).get(item.get("domain", ""), 0)
    score += min(max(float(affinity or 0), 0.0), 8.0) * 0.15
    return score

def rank_feed(items: Iterable[dict], query: str, interest_scores: dict | None = None) -> list[dict]:
    """Return a stable descending relevance feed."""
    indexed = list(enumerate(items))
    indexed.sort(key=lambda pair: (-relevance_score(pair[1], query, interest_scores), pair[0]))
    return [item for _, item in indexed]

def fetch_feed(query: str, language: str = "en", per_publisher: int = 5) -> list[dict]:
    """Fetch a small publisher-scoped RSS feed; intended for local prototyping."""
    items = []
    for publisher in PUBLISHERS:
        request = urllib.request.Request(
            build_feed_url(query, publisher["domain"], language),
            headers={"User-Agent": "LangBlue-Discover/1.0 (RSS reader)"},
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
        print(f"[{entry['publisher']}] {entry['title']}\\n{entry['summary']}\\n{entry['url']}\\n")
