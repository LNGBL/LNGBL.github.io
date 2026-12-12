const ENGINE_URLS = {
  google: q => 'https://www.google.com/search?q=' + encodeURIComponent(q),
  yahoo: q => 'https://search.yahoo.com/search?p=' + encodeURIComponent(q),
  ecosia: q => 'https://www.ecosia.org/search?q=' + encodeURIComponent(q),
  aol: q => 'https://search.aol.com/aol/search?q=' + encodeURIComponent(q),
  yandex: q => 'https://yandex.com/search/?text=' + encodeURIComponent(q)
};
const ENGINE_NAMES = { google:'Google', yahoo:'Yahoo', ecosia:'Ecosia', aol:'AOL', yandex:'Yandex' };
const PUBLISHERS = [
  {name:'Axios',domain:'axios.com'},
  {name:'CNN',domain:'cnn.com'},
  {name:'GB News',domain:'gbnews.com'},
  {name:'Novara Media',domain:'novaramedia.com'},
  {name:'Newsweek',domain:'newsweek.com'},
  {name:'The Economist',domain:'economist.com'},
  {name:'Bloomberg',domain:'bloomberg.com'},
  {name:'CNA',domain:'channelnewsasia.com'},
  {name:'CGTN',domain:'cgtn.com'}
];
const $ = id => document.getElementById(id);
const safeGet = (key, fallback) => { try { const value=localStorage.getItem(key); return value ? JSON.parse(value) : fallback; } catch { return fallback; } };
const safeSet = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch {} };
let selectedEngine = safeGet('langblue-search-engine','google');
if (!ENGINE_URLS[selectedEngine]) selectedEngine='google';
let interestScores = safeGet('langblue-news-interest-v1',{});
let personalizationEnabled = safeGet('langblue-search-personalization',true) !== false;
let dwellTimers = new WeakMap();

function openSearch(url) {
  const opened = window.open(url, '_blank', 'noopener,noreferrer');
  if (!opened) window.location.href = url;
}
function makeLink(title, detail, url, publisher) {
  const link=document.createElement('a');
  link.className='search-result-link';
  link.href=url;
  link.target='_blank';
  link.rel='noopener noreferrer';
  const heading=document.createElement('strong');
  heading.textContent=title;
  const description=document.createElement('span');
  description.textContent=detail;
  link.append(heading,description);
  if(publisher) {
    const start=()=> {
      if(!personalizationEnabled || dwellTimers.has(link)) return;
      const timer=window.setTimeout(()=>recordInterest(publisher,1),3000);
      dwellTimers.set(link,timer);
    };
    const stop=()=>{const timer=dwellTimers.get(link);if(timer){window.clearTimeout(timer);dwellTimers.delete(link);}};
    link.addEventListener('pointerenter',start);
    link.addEventListener('pointerleave',stop);
    link.addEventListener('focus',start);
    link.addEventListener('blur',stop);
    link.addEventListener('click',()=>recordInterest(publisher,4));
  }
  return link;
}
function recordInterest(publisher, amount) {
  if(!personalizationEnabled) return;
  interestScores[publisher]=(Number(interestScores[publisher])||0)+amount;
  safeSet('langblue-news-interest-v1',interestScores);
}
function setActiveTab(tab) {
  document.querySelectorAll('[data-search-tab]').forEach(button=>{
    const active=button.dataset.searchTab===tab;
    button.classList.toggle('active',active);
    button.setAttribute('aria-selected',String(active));
  });
  $('webSearchPanel').hidden=tab!=='web';
  $('newsSearchPanel').hidden=tab!=='news';
  $('memberSearchPanel').hidden=tab!=='members';
}
function renderWebLinks(query) {
  const box=$('webSearchLinks');box.replaceChildren();
  if(!query.trim()){box.textContent='Enter a search term first.';return;}
  const selected=ENGINE_NAMES[selectedEngine];
  box.append(makeLink('Open results in '+selected,'Search the web with your selected provider',ENGINE_URLS[selectedEngine](query)));
  const alternatives=document.createElement('p');
  alternatives.className='muted-copy';
  alternatives.textContent='Other available engines';
  box.append(alternatives);
  Object.keys(ENGINE_URLS).filter(engine=>engine!==selectedEngine).forEach(engine=>{
    box.append(makeLink(ENGINE_NAMES[engine],'Open the same search in '+ENGINE_NAMES[engine],ENGINE_URLS[engine](query)));
  });
}
function renderNewsLinks(query) {
  const box=$('newsSearchResults');box.replaceChildren();
  if(!query.trim()){box.textContent='Enter a topic or keyword first.';return;}
  const sorted=[...PUBLISHERS].sort((a,b)=>{
    if(!personalizationEnabled)return 0;
    return (Number(interestScores[b.domain])||0)-(Number(interestScores[a.domain])||0);
  });
  sorted.forEach(publisher=>{
    const scopedQuery='site:'+publisher.domain+' '+query;
    box.append(makeLink(publisher.name,'Search '+publisher.name+' coverage · via '+ENGINE_NAMES[selectedEngine],ENGINE_URLS[selectedEngine](scopedQuery),publisher.domain));
  });
}
document.querySelectorAll('[data-search-tab]').forEach(button=>button.addEventListener('click',()=>setActiveTab(button.dataset.searchTab)));
$('searchEngineSelect').value=selectedEngine;
$('searchEngineSelect').addEventListener('change',event=>{
  selectedEngine=ENGINE_URLS[event.target.value]?event.target.value:'google';
  safeSet('langblue-search-engine',selectedEngine);
  const query=$('webSearchQuery').value.trim();
  if(query)renderWebLinks(query);
  const newsQuery=$('newsSearchQuery').value.trim();
  if(newsQuery)renderNewsLinks(newsQuery);
});
$('runWebSearch').addEventListener('click',()=>{
  const query=$('webSearchQuery').value.trim();
  if(!query){$('webSearchQuery').focus();return;}
  renderWebLinks(query);
  openSearch(ENGINE_URLS[selectedEngine](query));
});
$('webSearchQuery').addEventListener('keydown',event=>{if(event.key==='Enter')$('runWebSearch').click();});
$('runNewsSearch').addEventListener('click',()=>renderNewsLinks($('newsSearchQuery').value.trim()));
$('newsSearchQuery').addEventListener('keydown',event=>{if(event.key==='Enter')$('runNewsSearch').click();});
$('searchPersonalization').checked=personalizationEnabled;
$('searchPersonalization').addEventListener('change',event=>{
  personalizationEnabled=event.target.checked;
  safeSet('langblue-search-personalization',personalizationEnabled);
  if(!personalizationEnabled){
    interestScores={};
    try{localStorage.removeItem('langblue-news-interest-v1');}catch{}
  }
  const query=$('newsSearchQuery').value.trim();
  if(query)renderNewsLinks(query);
});
