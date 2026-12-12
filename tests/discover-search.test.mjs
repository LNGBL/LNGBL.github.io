import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../site/index.html', import.meta.url), 'utf8');
const css = readFileSync(new URL('../site/assets/css/community.css', import.meta.url), 'utf8');
const search = readFileSync(new URL('../site/assets/js/discover-search.js', import.meta.url), 'utf8');
const edge = readFileSync(new URL('../supabase/functions/langblue-search-feed/index.ts', import.meta.url), 'utf8');
const python = readFileSync(new URL('../tools/search_feed.py', import.meta.url), 'utf8');

test('Discover Search is a first-page feed view, not a chat interface', () => {
  assert.match(html, /id="discoverSearchNav"/);
  assert.match(html, /id="discoverSearchView"/);
  assert.match(html, /id="discoverSearchFeed"/);
  assert.match(html, /id="discoverSearchQuery"/);
  assert.doesNotMatch(html, /search-hub/);
  assert.match(search, /setSearchMode/);
});

test('Search keeps the five external web engines available', () => {
  for (const engine of ['google:', 'yahoo:', 'ecosia:', 'aol:', 'yandex:']) {
    assert.ok(search.includes(engine), engine);
  }
  assert.match(html, /id="searchEngineSelect"/);
  assert.match(search, /window\.open/);
});

test('The live RSS service covers all nine selected publishers', () => {
  for (const domain of ['axios.com','cnn.com','gbnews.com','novaramedia.com','newsweek.com','economist.com','bloomberg.com','channelnewsasia.com','cgtn.com']) {
    assert.ok(edge.includes(domain), domain);
    assert.ok(html.includes('data-source-filter="' + domain + '"'), domain);
    assert.ok(python.includes(domain), domain);
  }
  assert.match(search, /FEED_ENDPOINT/);
  assert.match(search, /fetch\(FEED_ENDPOINT/);
  assert.match(edge, /news\.google\.com\/rss\/search/);
});

test('Feed cards are safe, source-attributed, and open the original result', () => {
  assert.match(search, /discover-feed-card/);
  assert.match(search, /noopener noreferrer/);
  assert.match(search, /Read article/);
  assert.match(edge, /Access-Control-Allow-Origin/);
  assert.match(edge, /AbortSignal\.timeout/);
});

test('Personalization is optional and remains device-local', () => {
  assert.match(search, /3000/);
  assert.match(search, /recordInterest\(item\.domain, 4\)/);
  assert.match(search, /langblue-news-interest-v1/);
  assert.match(html, /searchPersonalization/);
  assert.match(edge, /rateLimit/);
});

test('Search has the requested soft-neon galaxy visual treatment', () => {
  assert.match(css, /discover-galaxy/);
  assert.match(css, /radial-gradient/);
  assert.match(css, /discover-feed-card/);
  assert.match(css, /discover-search-mode/);
});
