import unittest
from datetime import datetime, timezone
from tools.search_feed import PUBLISHERS, build_feed_url, parse_rss, rank_feed, relevance_score

class SearchFeedTests(unittest.TestCase):
    def test_only_known_publishers_can_be_queried(self):
        from urllib.parse import parse_qs, urlparse
        self.assertEqual(parse_qs(urlparse(build_feed_url("climate", "cnn.com")).query)["q"], ["site:cnn.com climate"])
        with self.assertRaises(ValueError):
            build_feed_url("climate", "unknown.example")

    def test_empty_query_is_rejected(self):
        with self.assertRaises(ValueError):
            build_feed_url("   ", "cnn.com")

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

    def test_rank_prefers_query_match_and_recent_sources(self):
        now = datetime(2026, 12, 13, tzinfo=timezone.utc)
        matched = {"title":"Climate research update","summary":"New findings",
                   "domain":"cnn.com","published_at":"2026-12-12T23:00:00+00:00"}
        other = {"title":"Sports report","summary":"Match result","domain":"axios.com",
                 "published_at":"2026-12-12T23:00:00+00:00"}
        self.assertGreater(relevance_score(matched, "climate research", now=now),
                           relevance_score(other, "climate research", now=now))
        self.assertEqual(rank_feed([other, matched], "climate research")[0], matched)

if __name__ == "__main__":
    unittest.main()
