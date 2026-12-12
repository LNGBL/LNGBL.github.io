import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const html=readFileSync(new URL('../site/index.html',import.meta.url),'utf8');
const css=readFileSync(new URL('../site/assets/css/community.css',import.meta.url),'utf8');
const search=readFileSync(new URL('../site/assets/js/discover-search.js',import.meta.url),'utf8');
test('Discover is a three-mode Search hub, not Find members',()=>{
  assert.match(html,/<h2>Search<\/h2>/);
  for(const tab of ['web','news','members'])assert.ok(html.includes('data-search-tab="'+tab+'"'));
  assert.doesNotMatch(html,/<h2>Find members<\/h2>/);
});
test('Search supports all five selectable providers and hybrid external results',()=>{
  for(const engine of ['google:','yahoo:','ecosia:','aol:','yandex:'])assert.ok(search.includes(engine),engine);
  assert.match(search,/window\.open/);
  assert.match(search,/target='_blank'/);
});
test('News discovery covers the nine requested publishers',()=>{
  for(const domain of ['axios.com','cnn.com','gbnews.com','novaramedia.com','newsweek.com','economist.com','bloomberg.com','channelnewsasia.com','cgtn.com'])assert.ok(search.includes(domain),domain);
  assert.ok(search.includes("site:'+publisher.domain"));
});
test('Interest signals are local, weighted, and user-controllable',()=>{
  assert.match(search,/3000/);
  assert.match(search,/recordInterest\(publisher,4\)/);
  assert.match(search,/langblue-news-interest-v1/);
  assert.match(html,/searchPersonalization/);
  assert.match(css,/search-hub/);
});
