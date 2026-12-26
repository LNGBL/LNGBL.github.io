const $ = id => document.getElementById(id);

function setSearchMode(enabled) {
  const view = $('discoverSearchView');
  if (!view) return;
  document.body.classList.toggle('discover-search-mode', enabled);
  view.hidden = !enabled;
  $('discoverSearchNav')?.classList.toggle('active', enabled);
  document.querySelectorAll('[data-feed-link]').forEach(link => link.classList.remove('active'));
  if (!enabled) document.querySelector('[data-feed-link="latest"]')?.classList.add('active');
  if (enabled) $('discoverSearchNav')?.setAttribute('aria-current', 'page');
  else $('discoverSearchNav')?.removeAttribute('aria-current');
}

$('discoverSearchNav')?.addEventListener('click', event => {
  event.preventDefault();
  setSearchMode(true);
  if (location.hash !== '#discoverSearchView') history.replaceState(null, '', '#discoverSearchView');
  $('hashtagSearchInput')?.focus();
});

document.querySelectorAll('[data-feed-link]').forEach(link => {
  link.addEventListener('click', () => {
    setSearchMode(false);
    if (location.hash === '#discoverSearchView') history.replaceState(null, '', '#feed');
  });
});

window.addEventListener('langblue:hashtag-selected', () => {
  setSearchMode(false);
  history.replaceState(null, '', '#feed');
});

if (location.hash === '#discoverSearchView') setSearchMode(true);
