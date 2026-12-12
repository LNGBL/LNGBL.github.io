import unittest
from datetime import datetime, timezone
from tools.search_feed import (
    PUBLISHERS, build_feed_url, canonical_url, parse_rss,
    query_variants, rank_feed, relevance_score,
)


class SearchFeedTests(unittest.TestCase):
    def test_only_known_publishers_can_be_queried(self):
        from urllib.parse import parse_qs, urlparse
        self.assertEqual(parse_qs(urlparse(build_feed_url("climate", "cnn.com")).query)["q"], ["site:cnn.com climate"])
        with self.assertRaises(ValueError):
            build_feed_url("climate", "unknown.example")

    def test_empty_query_is_rejected(self):
        with self.assertRaises(ValueError):
            build_feed_url("   ", "cnn.com")

    def test_query_variants_include_precise_and_broad_passes(self):
        self.assertEqual(query_variants("climate policy"), ['"climate policy"', "climate policy"])
        self.assertEqual(query_variants("climate"), ["climate"])
        with self.assertRaises(ValueError):
            query_variants(" ")

    def test_parse_rss_extracts_safe_feed_fields(self):
        xml = """<?xml version="1.0"?><rss><channel><item>
        <title>Research &amp; science</title><link>https://example.com/story</link>
        <description><![CDATA[<p>A useful summary.</p>]]></description>
        <pubDate>Sat, 12 Dec 2026 10:00:00 GMT</pubDate>
        </item><item><title>Bad item</title><link>javascript:alert(1)</link></item>
        </channel></rss>"""
        items = parse_rss(xml, PUBLISHERS[0])
        self.assertEqual(len(items), 1)
        self.assertEqual(items[0]["title"], "Research & science")
        self.assertEqual(items[0]["summary"], "A useful summary.")
        self.assertEqual(items[0]["publisher"], "Axios")

    def test_malformed_xml_returns_empty_list(self):
        self.assertEqual(parse_rss("<rss>", PUBLISHERS[0]), [])

    def test_title_match_beats_summary_only_match(self):
        now = datetime(2026, 12, 13, tzinfo=timezone.utc)
        title_match = {"title": "Climate research update", "summary": "New findings",
                       "domain": "cnn.com", "published_at": "2026-12-12T23:00:00+00:00"}
        summary_match = {"title": "A general report", "summary": "Climate research findings",
                         "domain": "axios.com", "published_at": "2026-12-12T23:00:00+00:00"}
        self.assertGreater(relevance_score(title_match, "climate research", now)[0],
                           relevance_score(summary_match, "climate research", now)[0])

    def test_duplicate_urls_and_titles_are_removed(self):
        first = {"title": "Climate research update", "url": "https://www.example.com/story?utm_source=x#top",
                 "domain": "cnn.com"}
        duplicate_url = {"title": "Different headline", "url": "https://example.com/story",
                         "domain": "axios.com"}
        duplicate_title = {"title": "CLIMATE research update!", "url": "https://other.example/story",
                           "domain": "gbnews.com"}
        result = rank_feed([first, duplicate_url, duplicate_title], "climate research")
        self.assertEqual(len(result), 1)
        self.assertEqual(result[0]["domain"], "cnn.com")
        self.assertEqual(canonical_url(first["url"]), canonical_url(duplicate_url["url"]))

    def test_rank_returns_transparent_reasons(self):
        now = datetime(2026, 12, 13, tzinfo=timezone.utc)
        matched = {"title": "Climate research update", "summary": "A detailed report with substantial context.",
                   "domain": "cnn.com", "published_at": "2026-12-12T23:00:00+00:00"}
        other = {"title": "Sports report", "summary": "Match result", "domain": "axios.com",
                 "published_at": "2026-12-12T23:00:00+00:00"}
        result = rank_feed([other, matched], "climate research", now=now)
        self.assertEqual(result[0]["title"], matched["title"])
        self.assertIn("rank_score", result[0])
        self.assertIn("title match 100%", result[0]["rank_reasons"])

    def test_freshness_affects_ranking(self):
        now = datetime(2026, 12, 13, tzinfo=timezone.utc)
        fresh = {"title": "Research update", "summary": "", "published_at": "2026-12-13T00:00:00+00:00"}
        old = {"title": "Research update", "summary": "", "published_at": "2026-12-01T00:00:00+00:00"}
        self.assertGreater(relevance_score(fresh, "research", now)[0],
                           relevance_score(old, "research", now)[0])


if __name__ == "__main__":
    unittest.main()
