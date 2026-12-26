import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../site/index.html', import.meta.url), 'utf8');
const css = readFileSync(new URL('../site/assets/css/community.css', import.meta.url), 'utf8');
const search = readFileSync(new URL('../site/assets/js/discover-search.js', import.meta.url), 'utf8');
const community = readFileSync(new URL('../site/assets/js/community-app.js', import.meta.url), 'utf8');

test('The existing galaxy Discover view is the only hashtag search surface', () => {
  assert.match(html, /id="discoverSearchNav"/);
  assert.match(html, /id="discoverSearchView"/);
  assert.match(html, /id="hashtagSearchInput"/);
  assert.match(html, /id="hashtagResults"/);
  assert.equal((html.match(/id="hashtagSearchInput"/g) || []).length, 1);
  assert.equal((html.match(/id="hashtagResults"/g) || []).length, 1);
  const discoverStart = html.indexOf('<section class="discover-search-view" id="discoverSearchView"');
  const discoverEnd = html.indexOf('<div class="feed-tabs"', discoverStart);
  assert.ok(discoverStart >= 0 && discoverEnd > discoverStart, "Discover view boundaries should exist");
  const discoverMarkup = html.slice(discoverStart, discoverEnd);
  assert.doesNotMatch(discoverMarkup, /id="discoverSearchQuery"|id="discoverSearchForm"|id="searchEngineSelect"|id="discoverSearchFeed"|id="memberSearch"/);
  assert.doesNotMatch(html, /id="discoverSearchQuery"|id="discoverSearchForm"|id="searchEngineSelect"|id="discoverSearchFeed"/);
  assert.doesNotMatch(html, /id="hashtagSearch"[^>]*class="side-card"/);
  assert.match(search, /setSearchMode/);
});

test('Discover search contains no news feed, member directory, or external search engine', () => {
  assert.doesNotMatch(search, /FEED_ENDPOINT|window\.open|google|yahoo|ecosia|yandex|discoverSearchFeed|memberSearch/);
  assert.doesNotMatch(html, /data-source-filter=|data-discover-sort=|data-discover-mode=/);
});

test('Hashtag search reuses multilingual normalization and relevance ranking', () => {
  assert.match(community, /normalizeRoomSearchText/);
  assert.match(community, /scoreRoomSearchMatch/);
  assert.match(community, /from\('community_hashtags'\)/);
  assert.match(community, /langblue:hashtag-selected/);
  assert.match(css, /discover-hashtag-search/);
  assert.match(css, /discover-hashtag-result/);
});

test('Selecting a hashtag applies the existing feed hashtag filter and returns to Feed', () => {
  assert.match(community, /activeHashtag=row\.tag/);
  assert.match(community, /contains\('hashtags',\[activeHashtag\]\)/);
  assert.match(search, /langblue:hashtag-selected/);
  assert.match(search, /history\.replaceState/);
});

test('The galaxy theme remains available for the single search view', () => {
  assert.match(css, /discover-galaxy/);
  assert.match(css, /radial-gradient/);
  assert.match(css, /discover-search-mode/);
});
