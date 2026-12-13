const SUPABASE_URL = 'https://ocxeyponzzcvlrvwndji.supabase.co';
const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_Ciwi3i81I-1_h-rtFF5Djw_ZPthKnRg';
const FEED_ENDPOINT = SUPABASE_URL + '/functions/v1/langblue-search-feed';

const ENGINE_URLS = {
  google: q => 'https://www.google.com/search?q=' + encodeURIComponent(q),
  yahoo: q => 'https://search.yahoo.com/search?p=' + encodeURIComponent(q),
  ecosia: q => 'https://www.ecosia.org/search?q=' + encodeURIComponent(q),
  aol: q => 'https://search.aol.com/aol/search?q=' + encodeURIComponent(q),
  yandex: q => 'https://yandex.com/search/?text=' + encodeURIComponent(q)
};
const $ = id => document.getElementById(id);
const safeGet = (key, fallback) => {
  try { const value = localStorage.getItem(key); return value ? JSON.parse(value) : fallback; }
  catch { return fallback; }
};
const safeSet = (key, value) => {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch {}
};
let selectedEngine = safeGet('langblue-search-engine', 'google');
if (!ENGINE_URLS[selectedEngine]) selectedEngine = 'google';
let interestScores = safeGet('langblue-news-interest-v1', {});
let personalizationEnabled = safeGet('langblue-search-personalization', true) !== false;
let currentItems = [];
let currentSources = [];
let currentSort = 'top';
let currentSource = 'all';
let currentMode = 'feed';
let activeController = null;
const dwellTimers = new WeakMap();

function setSearchMode(enabled) {
  document.body.classList.toggle('discover-search-mode', enabled);
  $('discoverSearchView').hidden = !enabled;
  $('discoverSearchNav')?.classList.toggle('active', enabled);
  document.querySelectorAll('[data-feed-link]').forEach(link => link.classList.remove('active'));
  if (!enabled) document.querySelector('[data-feed-link="latest"]')?.classList.add('active');
  if (enabled) {
    $('discoverSearchNav')?.setAttribute('aria-current', 'page');
  } else {
    $('discoverSearchNav')?.removeAttribute('aria-current');
  }
}
$('discoverSearchNav')?.addEventListener('click', event => {
  event.preventDefault();
  setSearchMode(true);
  if (location.hash !== '#discoverSearchView') history.replaceState(null, '', '#discoverSearchView');
  $('discoverSearchQuery').focus();
});
document.querySelectorAll('[data-feed-link]').forEach(link => {
  link.addEventListener('click', () => {
    setSearchMode(false);
    if (location.hash === '#discoverSearchView') history.replaceState(null, '', '#feed');
  });
});
if (location.hash === '#discoverSearchView') setSearchMode(true);

function openExternalSearch(query) {
  const url = ENGINE_URLS[selectedEngine](query);
  const opened = window.open(url, '_blank', 'noopener,noreferrer');
  if (opened) opened.opener = null;
}

function recordInterest(domain, amount) {
  if (!personalizationEnabled || !domain) return;
  interestScores[domain] = (Number(interestScores[domain]) || 0) + amount;
  safeSet('langblue-news-interest-v1', interestScores);
}

function displayDate(value) {
  if (!value) return 'Date unavailable';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Date unavailable';
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}

function makeEmpty(title, detail) {
  const empty = document.createElement('div');
  empty.className = 'discover-empty';
  const star = document.createElement('span');
  star.textContent = '✦';
  const heading = document.createElement('strong');
  heading.textContent = title;
  const copy = document.createElement('p');
  copy.textContent = detail;
  empty.append(star, heading, copy);
  return empty;
}

function renderFeed() {
  const feed = $('discoverSearchFeed');
  feed.replaceChildren();
  let items = currentItems.filter(item => currentSource === 'all' || item.domain === currentSource);
  if (currentSort === 'latest') {
    items = [...items].sort((a, b) => new Date(b.published_at || 0) - new Date(a.published_at || 0));
  } else {
    // The server's relevance/freshness score is authoritative. Local source
    // affinity is only a small tie-breaker and never replaces topic relevance.
    items = [...items].sort((a, b) =>
      (Number(b.rank_score) || 0) - (Number(a.rank_score) || 0) ||
      (personalizationEnabled ? (Number(interestScores[b.domain]) || 0) - (Number(interestScores[a.domain]) || 0) : 0)
    );
  }
  if (!items.length) {
    feed.append(makeEmpty('No matching stories yet.', 'Try another phrase or choose a different publisher filter.'));
    return;
  }

  items.forEach(item => {
    const card = document.createElement('article');
    card.className = 'discover-feed-card';
    const meta = document.createElement('div');
    meta.className = 'discover-feed-meta';
    const source = document.createElement('span');
    source.className = 'discover-feed-source';
    source.textContent = item.publisher || 'Publisher';
    const date = document.createElement('time');
    date.className = 'discover-feed-date';
    date.textContent = displayDate(item.published_at);
    if (item.published_at) date.dateTime = item.published_at;
    meta.append(source, date);

    const articleUrl = (() => {
      try {
        const parsed = new URL(item.url);
        return ['https:', 'http:'].includes(parsed.protocol) ? parsed.href : null;
      } catch { return null; }
    })();
    const title = document.createElement('h3');
    if (articleUrl) {
      const titleLink = document.createElement('a');
      titleLink.className = 'discover-feed-title-link';
      titleLink.href = articleUrl;
      titleLink.target = '_blank';
      titleLink.rel = 'noopener noreferrer';
      titleLink.textContent = item.title || 'Untitled story';
      titleLink.addEventListener('click', () => recordInterest(item.domain, 4));
      title.append(titleLink);
    } else {
      title.textContent = item.title || 'Untitled story';
    }
    const summary = document.createElement('p');
    summary.textContent = item.summary || 'Open the original publisher page to read this report.';
    const ranking = document.createElement('p');
    ranking.className = 'discover-feed-ranking';
    ranking.textContent = Array.isArray(item.rank_reasons) && item.rank_reasons.length
      ? 'Why this appears: ' + item.rank_reasons.join(' · ')
      : 'Ranked by topic relevance, freshness and publisher diversity.';
    const actions = document.createElement('div');
    actions.className = 'discover-feed-actions';
    const attribution = document.createElement('span');
    attribution.textContent = 'Original publisher · ' + (item.domain || '');
    const link = document.createElement('a');
    if (articleUrl) {
      link.href = articleUrl;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.textContent = 'Read article ↗';
      link.addEventListener('click', () => recordInterest(item.domain, 4));
    } else {
      link.href = '#';
      link.setAttribute('aria-disabled', 'true');
      link.textContent = 'Source link unavailable';
    }
    actions.append(attribution, link);
    card.append(meta, title, summary, ranking, actions);

    const start = () => {
      if (!personalizationEnabled || dwellTimers.has(card)) return;
      const timer = window.setTimeout(() => recordInterest(item.domain, 1), 3000);
      dwellTimers.set(card, timer);
    };
    const stop = () => {
      const timer = dwellTimers.get(card);
      if (timer) { window.clearTimeout(timer); dwellTimers.delete(card); }
    };
    card.addEventListener('pointerenter', start);
    card.addEventListener('pointerleave', stop);
    card.addEventListener('focusin', start);
    card.addEventListener('focusout', stop);
    feed.append(card);
  });
}

function updateSortButtons() {
  document.querySelectorAll('[data-discover-sort]').forEach(button => {
    const active = button.dataset.discoverSort === currentSort;
    button.classList.toggle('active', active);
    button.setAttribute('aria-selected', String(active));
  });
}
function updateSourceButtons() {
  document.querySelectorAll('[data-source-filter]').forEach(button => {
    button.classList.toggle('active', button.dataset.sourceFilter === currentSource);
  });
}
updateSortButtons();
function setMode(mode) {
  currentMode = mode;
  const members = mode === 'members';
  $('discoverSearchForm').hidden = members;
  $('discover-toolbar')?.classList.toggle('members-active', members);
  $('discoverSourceFilters').hidden = members;
  $('discoverSearchStatus').hidden = members;
  $('discoverSearchFeed').hidden = members;
  $('discoverMembersPanel').hidden = !members;
  document.querySelectorAll('[data-discover-mode]').forEach(button => {
    const active = button.dataset.discoverMode === mode;
    button.classList.toggle('active', active);
    button.setAttribute('aria-selected', String(active));
  });
  document.querySelectorAll('[data-discover-sort]').forEach(button => {
    button.disabled = members;
  });
  updateSortButtons();
  if (members) $('memberSearch').focus();
}

async function runFeedSearch(query) {
  const cleanQuery = query.trim().replace(/\s+/g, ' ').slice(0, 180);
  if (cleanQuery.length < 2) {
    $('discoverSearchStatus').textContent = 'Enter at least two characters to search.';
    $('discoverSearchQuery').focus();
    return;
  }
  if (activeController) activeController.abort();
  activeController = new AbortController();
  const submit = document.querySelector('#discoverSearchForm button[type="submit"]');
  submit.disabled = true;
  submit.textContent = 'Searching…';
  $('discoverSearchStatus').textContent = 'Gathering matching headlines from the selected publishers…';
  $('discoverSearchFeed').replaceChildren(makeEmpty('Searching the signal…', 'Checking publisher-scoped RSS results.'));

  try {
    const response = await fetch(FEED_ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'apikey': SUPABASE_PUBLISHABLE_KEY
      },
      body: JSON.stringify({ query: cleanQuery }),
      signal: activeController.signal
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const gatewayCode = response.headers.get('sb-error-code');
      const detail = data.error || ('Search service returned HTTP ' + response.status);
      throw new Error(gatewayCode ? detail + ' (' + gatewayCode + ')' : detail);
    }
    currentItems = Array.isArray(data.items) ? data.items : [];
    currentSources = Array.isArray(data.sources) ? data.sources : [];
    currentSource = 'all';
    updateSourceButtons();
    const available = currentSources.filter(source => source.available).length;
    $('discoverSearchStatus').textContent = currentItems.length
      ? currentItems.length + ' stories · ' + available + ' of ' + currentSources.length + ' publishers responding · ' + displayDate(data.generated_at)
      : 'No stories were returned. Try a broader topic or search again later.';
    renderFeed();
  } catch (error) {
    if (error.name === 'AbortError') return;
    currentItems = [];
    $('discoverSearchStatus').textContent = error.message || 'Could not load the search feed.';
    $('discoverSearchFeed').replaceChildren(makeEmpty('The feed could not be loaded.', error.message || 'Please try again in a moment. The community feed is unaffected.'));
  } finally {
    submit.disabled = false;
    submit.innerHTML = 'Search <span aria-hidden="true">↗</span>';
  }
}

$('discoverSearchForm').addEventListener('submit', event => {
  event.preventDefault();
  setMode('feed');
  runFeedSearch($('discoverSearchQuery').value);
});
$('discoverSearchQuery').addEventListener('keydown', event => {
  if (event.key === 'Enter') { event.preventDefault(); $('discoverSearchForm').requestSubmit(); }
});
document.querySelectorAll('[data-discover-sort]').forEach(button => {
  button.addEventListener('click', () => {
    currentSort = button.dataset.discoverSort;
    updateSortButtons();
    renderFeed();
  });
});
document.querySelectorAll('[data-discover-mode]').forEach(button => {
  button.addEventListener('click', () => setMode(button.dataset.discoverMode));
});
document.querySelectorAll('[data-source-filter]').forEach(button => {
  button.addEventListener('click', () => {
    currentSource = button.dataset.sourceFilter;
    updateSourceButtons();
    renderFeed();
  });
});

$('searchEngineSelect').value = selectedEngine;
$('searchEngineSelect').addEventListener('change', event => {
  selectedEngine = ENGINE_URLS[event.target.value] ? event.target.value : 'google';
  safeSet('langblue-search-engine', selectedEngine);
});
$('openProviderSearch').addEventListener('click', () => {
  const query = $('discoverSearchQuery').value.trim();
  if (!query) { $('discoverSearchQuery').focus(); return; }
  openExternalSearch(query);
});

$('searchPersonalization').checked = personalizationEnabled;
$('searchPersonalization').addEventListener('change', event => {
  personalizationEnabled = event.target.checked;
  safeSet('langblue-search-personalization', personalizationEnabled);
  if (!personalizationEnabled) {
    interestScores = {};
    try { localStorage.removeItem('langblue-news-interest-v1'); } catch {}
  }
  renderFeed();
});
