import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeRoomSearchText,
  tokenizeRoomSearch,
  buildRoomSearchFilter,
  scoreRoomSearchMatch
} from '../site/assets/js/room-search.js';

test('normalizes Persian and Arabic spelling variants and invisible joiners', () => {
  assert.equal(normalizeRoomSearchText('كِتاب يَادگيری می‌روم'), 'کتاب یادگیری می روم');
});

test('builds a bounded first-party keyword filter without passing raw punctuation', () => {
  assert.deepEqual(tokenizeRoomSearch('  industry, worker & society  '), ['industry', 'worker', 'society']);
  const filter = buildRoomSearchFilter('کسب‌وکار');
  assert.match(filter, /body\.ilike\.%کسب%/);
  assert.doesNotMatch(filter, /[()'"\\]/);
  assert.equal(buildRoomSearchFilter('!!!'), '');
});

test('ranks exact phrases above broad partial keyword matches', () => {
  const exact = scoreRoomSearchMatch('The relation between industry and society matters.', 'industry and society');
  const broad = scoreRoomSearchMatch('Industry changes the way people work.', 'industry and society');
  assert.ok(exact > broad);
  assert.equal(scoreRoomSearchMatch('unrelated words only', 'industry society'), 0);
});

test('keeps relevance scoring deterministic for multilingual content', () => {
  assert.ok(scoreRoomSearchMatch('رابطه صنعت و جامعه', 'صنعت جامعه') > 0);
  assert.equal(scoreRoomSearchMatch('رابطه صنعت و جامعه', 'جامعه صنعت'), scoreRoomSearchMatch('رابطه صنعت و جامعه', 'صنعت جامعه'));
});
