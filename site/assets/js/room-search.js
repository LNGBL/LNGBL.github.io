const ARABIC_MARKS = /[\u064B-\u065F\u0670\u0640]/gu;

export function normalizeRoomSearchText(value) {
  return String(value ?? '')
    .normalize('NFKC')
    .toLocaleLowerCase()
    .replace(ARABIC_MARKS, '')
    .replace(/[يى]/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/[\u200c\u200d]/g, ' ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

export function tokenizeRoomSearch(value) {
  return [...new Set(normalizeRoomSearchText(value).split(' ').filter(token => token.length >= 2))].slice(0, 6);
}

function databaseTokenVariants(token) {
  const variants = new Set([token]);
  if (token.includes('ی')) variants.add(token.replace(/ی/g, 'ي'));
  if (token.includes('ک')) variants.add(token.replace(/ک/g, 'ك'));
  if (token.includes('ی') && token.includes('ک')) {
    variants.add(token.replace(/ی/g, 'ي').replace(/ک/g, 'ك'));
  }
  return [...variants];
}

export function buildRoomSearchFilter(value) {
  const variants = [...new Set(tokenizeRoomSearch(value).flatMap(databaseTokenVariants))];
  return variants.map(token => 'body.ilike.%' + token + '%').join(',');
}

export function scoreRoomSearchMatch(value, query) {
  const body = normalizeRoomSearchText(value);
  const phrase = normalizeRoomSearchText(query);
  const tokens = tokenizeRoomSearch(query);
  if (!body || !phrase || !tokens.length) return 0;

  const phraseMatch = body.includes(phrase);
  const matched = tokens.filter(token => body.includes(token));
  const coverage = matched.length / tokens.length;
  const prefixMatches = matched.filter(token => body.startsWith(token)).length;

  return (phraseMatch ? 100 : 0)
    + coverage * 50
    + (matched.length === tokens.length ? 30 : 0)
    + prefixMatches * 2;
}
