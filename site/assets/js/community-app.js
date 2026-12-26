import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.120.0';
import { buildRoomSearchFilter, scoreRoomSearchMatch } from './room-search.js';

const SUPABASE_URL = 'https://ocxeyponzzcvlrvwndji.supabase.co';
const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_Ciwi3i81I-1_h-rtFF5Djw_ZPthKnRg';
const POLICY_VERSION = '2026-12-11-r3';
const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
});

const $ = (id) => document.getElementById(id);
const authDialog = $('authDialog');
const rulesDialog = $('rulesDialog');
const profileDialog = $('profileDialog');
const reportDialog = $('reportDialog');
const composer = $('composer');
const postText = $('postText');
const postList = $('postList');
const toast = $('toast');
let currentUser = null;
let currentProfile = null;
let activeReportPost = null;
let authMode = 'signup';
let currentFeed = 'latest';
let feedLoadSequence = 0;
let sessionLoadSequence = 0;
let currentFollowIds = new Set();
let activePublicProfile = null;
let activeNetwork = 'following';
let activeCommentPost = null;
let activeCommentChannel = null;
let activeCommentRows = [];
let activeCommentNames = new Map();
let activeRoomSearch = '';
let activeThreadSearch = '';
let commentTypingTimer = null;
let commentRefreshTimer = null;
let commentPollTimer = null;
let activeQuotePost = null;
let maintenanceEndsAt = null;
let activeProfileTimeline = 'posts';
let currentCommunityPaid = false;
let communityCooldownUntil = null;
let activeHashtag = null;
let likeHoldTimer = null;
let reactionPickerOpened = false;
let birthdayAlreadySet = false;
let composerPreviewUrls = [];
let discoveryAccess = { verified_age_band: null, can_discover_friends: false, can_date: false, verification_status: 'unverified' };

function applyTheme(theme) {
  const allowed = ['light','dark','teal','mustard','burgundy','cream'];
  const selected = allowed.includes(theme) ? theme : 'light';
  document.documentElement.dataset.theme = selected;
  if ($('themeSelect')) $('themeSelect').value = selected;
  try { localStorage.setItem('langblue-theme', selected); } catch {}
}
function notify(message) {
  toast.textContent = message;
  toast.classList.add('show');
  window.clearTimeout(notify.timer);
  notify.timer = window.setTimeout(() => toast.classList.remove('show'), 3200);
}
function showError(error) {
  console.error(error);
  notify(error?.message || 'Something went wrong. Please try again.');
}
function updateMaintenanceCountdown() {
  const node = $('maintenanceCountdown');
  if (!node || $('maintenanceOverlay')?.hidden) return;
  const remaining = maintenanceEndsAt ? new Date(maintenanceEndsAt).getTime() - Date.now() : 0;
  if (!maintenanceEndsAt || remaining <= 0) {
    node.textContent = 'Checking service health…';
    return;
  }
  const seconds = Math.ceil(remaining / 1000);
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const rest = seconds % 60;
  node.textContent = hours
    ? hours + ':' + String(minutes).padStart(2,'0') + ':' + String(rest).padStart(2,'0')
    : String(minutes).padStart(2,'0') + ':' + String(rest).padStart(2,'0');
}
async function refreshMaintenanceState() {
  const overlay = $('maintenanceOverlay');
  if (!overlay) return;
  const { data, error } = await supabase.from('platform_maintenance_state')
    .select('mode,ends_at,reason_fa,reason_en').eq('singleton', true).maybeSingle();
  if (error) { console.warn('Maintenance state unavailable:', error.message); return; }
  const hasNotExpired = !data?.ends_at || new Date(data.ends_at).getTime() > Date.now();
  const active = Boolean(data && data.mode !== 'open' && hasNotExpired);
  overlay.hidden = !active;
  document.body.classList.toggle('maintenance-active', active);
  if (!active) { maintenanceEndsAt = null; return; }
  maintenanceEndsAt = data.ends_at || null;
  const persian = /^fa/i.test(navigator.language || '');
  $('maintenanceTitle').textContent = data.mode === 'scheduled'
    ? (persian ? 'نگهداری برنامه‌ریزی‌شده' : 'Scheduled maintenance')
    : (persian ? 'حفاظت موقت از سرویس' : 'Temporary service protection');
  $('maintenanceMessage').textContent = persian ? data.reason_fa : data.reason_en;
  updateMaintenanceCountdown();
}
refreshMaintenanceState();
window.setInterval(refreshMaintenanceState, 30000);
window.setInterval(updateMaintenanceCountdown, 1000);
function setComposerAccess() {
  const enabled = Boolean(currentUser && currentProfile);
  postText.disabled = !enabled;
  $('postLanguage').disabled = !enabled;
  if ($('researchAttestation')) $('researchAttestation').disabled = !enabled;
  $('composerSubmit').disabled = !enabled;
  $('signInPrompt').hidden = enabled;
  $('accountButton').textContent = currentUser ? (currentProfile?.username ? '@' + currentProfile.username : 'My account') : 'Sign in';

  const profileTitle = $('profileCardName');
  const profileDetails = $('profileCardDetails');
  if (profileTitle && profileDetails) {
    if (currentProfile) {
      profileTitle.textContent = currentProfile.display_name || 'LangBlue member';
      const bio = currentProfile.bio ? ' · ' + currentProfile.bio : '';
      profileDetails.textContent = '@' + currentProfile.username + bio;
      profileDetails.dir = /[\u0600-\u06FF]/.test(profileDetails.textContent) ? 'auto' : 'ltr';
    } else if (currentUser) {
      profileTitle.textContent = 'Complete your profile';
      profileDetails.textContent = 'Save your profile details once to unlock publishing and community features.';
      profileDetails.dir = 'auto';
    } else {
      profileTitle.textContent = 'Sign in to LangBlue';
      profileDetails.textContent = 'Sign in to create your profile and join the community.';
      profileDetails.dir = 'auto';
    }
  }
  if ($('editProfileButton')) {
    $('editProfileButton').disabled = !currentUser;
    $('editProfileButton').textContent = currentProfile ? 'Edit profile' : 'Complete profile';
  }
}
function setAuthMode(mode) {
  authMode = mode;
  const signup = mode === 'signup';
  $('signupFields').hidden = !signup;
  $('authUsername').disabled = !signup;
  $('authPassword').setAttribute('autocomplete', signup ? 'new-password' : 'current-password');
  $('authDisplayName').disabled = !signup;
  $('authSubmit').textContent = signup ? 'Create account' : 'Sign in';
  $('resetPasswordButton').hidden = signup;
  $('signupMode').classList.toggle('active', signup);
  $('loginMode').classList.toggle('active', !signup);
  $('authHeading').textContent = signup ? 'Join LangBlue' : 'Welcome back';
  $('authMessage').textContent = signup
    ? 'Use an email you can verify. Choose a public username that does not reveal private information.'
    : 'Sign in to publish posts and manage your profile.';
}
function openAuth(mode = 'signup') {
  setAuthMode(mode);
  authDialog.showModal();
}
async function ensureProfile(user) {
  const { data: existing, error } = await supabase
    .from('community_profiles')
    .select('id,public_id,username,display_name,bio,interests,spotify_track_url,account_type,learning_language,learning_level,blue_verified,gold_verified,avatar_path,profile_media_count,profile_visibility')
    .eq('id', user.id)
    .maybeSingle();
  if (error) throw error;
  if (existing) {
    currentProfile = existing;
    setComposerAccess();
    return true;
  }

  // Never create a community profile automatically from signup metadata.
  // The username may already belong to another member, and concurrent auth
  // events must not repeatedly submit conflicting INSERT requests.
  const metadata = user.user_metadata || {};
  let username = String(metadata.username || '').toLowerCase();
  const displayName = String(metadata.display_name || '').trim();
  let usernameTaken = false;
  if (/^[a-z0-9_]{3,24}$/.test(username)) {
    const { data: taken, error: usernameCheckError } = await supabase
      .from('community_profiles')
      .select('id')
      .ilike('username', username)
      .neq('id', user.id)
      .maybeSingle();
    if (usernameCheckError) throw usernameCheckError;
    usernameTaken = Boolean(taken);
    if (usernameTaken) username = '';
  } else {
    username = '';
  }

  $('profileUsername').value = username;
  $('profileDisplayName').value = displayName;
  $('profileAccountType').value = metadata.account_type || 'learner';
  $('profileLearningLanguage').value = metadata.learning_language || 'en';
  $('profileLearningLevel').value = metadata.learning_level || 'A1';
  $('profileVisibility').value = 'public';
  if (!profileDialog.open) profileDialog.showModal();
  if (usernameTaken) notify('That username is already taken. Please choose another one.');
  setComposerAccess();
  return false;
}
async function refreshSession(session) {
  const sessionSequence = ++sessionLoadSequence;
  const previousUserId = currentUser?.id || null;
  currentUser = session?.user || null;
  if (previousUserId !== (currentUser?.id || null)) {
    currentFollowIds = new Set();
    currentCommunityPaid = false;
  }
  currentProfile = null;
  if (!currentUser) {
    currentFollowIds = new Set();
    discoveryAccess = { verified_age_band: null, can_discover_friends: false, can_date: false, verification_status: 'unverified' };
    currentFeed = 'latest';
    document.querySelectorAll('.tab').forEach(tab => {
      const active = tab.dataset.feed === 'latest';
      tab.classList.toggle('active', active);
      tab.setAttribute('aria-selected', String(active));
    });
    setComposerAccess();
    // The public feed should not wait for secondary panels to finish.
    const feedTask = loadFeed().catch(showError);
    const panelResults = await Promise.allSettled([
      loadNetwork(activeNetwork),
      loadPeopleSuggestions(),
      loadDatingPanel()
    ]);
    if (sessionSequence !== sessionLoadSequence) return;
    panelResults.forEach(result => { if (result.status === 'rejected') showError(result.reason); });
    await feedTask;
    return;
  }

  const { data: acceptance, error } = await supabase
    .from('community_policy_acceptances')
    .select('policy_version')
    .eq('user_id', currentUser.id)
    .eq('policy_version', POLICY_VERSION)
    .maybeSingle();
  if (error) throw error;
  if (sessionSequence !== sessionLoadSequence) return;
  if (!acceptance) {
    setComposerAccess();
    if (!rulesDialog.open) rulesDialog.showModal();
    await loadFeed();
    return;
  }

  await ensureProfile(currentUser);
  if (sessionSequence !== sessionLoadSequence) return;
  // Start the primary feed before discovery, subscription and dashboard reads.
  const feedTask = loadFeed().catch(showError);
  const [discoveryTask, subscriptionTask, birthdayTask, followTask] = await Promise.allSettled([
    refreshDiscoveryAccess(),
    supabase.from('community_subscriptions')
      .select('id').eq('user_id', currentUser.id).eq('status', 'active')
      .gt('expires_at', new Date().toISOString()).limit(1),
    supabase.rpc('community_is_birthday_today'),
    loadFollowState()
  ]);
  if (discoveryTask.status === 'rejected') showError(discoveryTask.reason);
  if (followTask.status === 'rejected') showError(followTask.reason);

  if (subscriptionTask.status === 'fulfilled') {
    const subResult = subscriptionTask.value;
    if (subResult.error) showError(subResult.error);
    else currentCommunityPaid = Boolean(subResult.data?.length);
  } else showError(subscriptionTask.reason);

  if (birthdayTask.status === 'fulfilled') {
    const birthdayResult = birthdayTask.value;
    if (birthdayResult.error) showError(birthdayResult.error);
    else if (birthdayResult.data === true) {
      const dayKey = 'langblue-birthday-' + new Date().toISOString().slice(0, 10);
      try {
        if (localStorage.getItem(dayKey) !== '1') {
          notify('Happy birthday from LangBlue!');
          localStorage.setItem(dayKey, '1');
        }
      } catch { notify('Happy birthday from LangBlue!'); }
    }
  } else showError(birthdayTask.reason);

  // The feed may have painted while follow state was loading; reconcile labels.
  postList.querySelectorAll('[data-action="follow"]').forEach(button => {
    button.textContent = currentFollowIds.has(button.dataset.userId) ? '✓ Following' : '+ Follow';
  });

  const backgroundResults = await Promise.allSettled([
    feedTask,
    loadNetwork(activeNetwork),
    loadPeopleSuggestions(),
    loadDatingPanel(),
    loadModerationQueue(),
    refreshFocusState()
  ]);
  if (sessionSequence !== sessionLoadSequence) return;
  backgroundResults.forEach(result => { if (result.status === 'rejected') showError(result.reason); });
}

async function loadFeed() {
  const loadSequence = ++feedLoadSequence;
  let query = supabase.from('community_posts')
    .select('id,author_id,body,language,status,created_at,link_url,content_warning,is_adult_content,repost_of_id,hashtags')
    .in('status', ['published', 'pending'])
    .order('created_at', { ascending: false })
    .limit(40);
  if (currentFeed === 'mine' && currentUser) query = query.eq('author_id', currentUser.id);
  if(activeHashtag) query=query.contains('hashtags',[activeHashtag]);
  let roomSearchOrder = null;
  if(activeRoomSearch){
    const searchFilter = buildRoomSearchFilter(activeRoomSearch);
    if(!searchFilter){
      query=query.eq('id','00000000-0000-0000-0000-000000000000');
    }else{
      const [postMatches,replyMatches]=await Promise.all([
        supabase.from('community_posts').select('id,body,created_at').eq('status','published').or(searchFilter).limit(160),
        currentUser
          ? supabase.from('community_post_comments').select('post_id,body,created_at').or(searchFilter).limit(240)
          : Promise.resolve({data:[],error:null})
      ]);
      if(loadSequence!==feedLoadSequence)return;
      if(postMatches.error){showError(postMatches.error);return;}
      if(replyMatches.error){showError(replyMatches.error);return;}
      const matchScores=new Map();
      const addMatch=(postId,score,createdAt)=>{
        if(!postId||score<=0)return;
        const previous=matchScores.get(postId);
        const timestamp=createdAt?new Date(createdAt).getTime():0;
        if(!previous||score>previous.score||(score===previous.score&&timestamp>previous.timestamp)){
          matchScores.set(postId,{score,timestamp});
        }
      };
      for(const row of postMatches.data||[]){
        addMatch(row.id,scoreRoomSearchMatch(row.body,activeRoomSearch)+5,row.created_at);
      }
      for(const row of replyMatches.data||[]){
        addMatch(row.post_id,scoreRoomSearchMatch(row.body,activeRoomSearch),row.created_at);
      }
      const rankedIds=[...matchScores.entries()]
        .sort((a,b)=>b[1].score-a[1].score||b[1].timestamp-a[1].timestamp)
        .slice(0,40)
        .map(([postId])=>postId);
      roomSearchOrder=new Map(rankedIds.map((postId,index)=>[postId,index]));
      query=rankedIds.length
        ? query.in('id',rankedIds)
        : query.eq('id','00000000-0000-0000-0000-000000000000');
    }
  }
  if(currentFeed==='saved'&&currentUser){
    const {data:bookmarks,error:bookmarkError}=await supabase.from('community_post_bookmarks').select('post_id').eq('user_id',currentUser.id).order('created_at',{ascending:false}).limit(40);
    if(bookmarkError){showError(bookmarkError);return;}
    const savedPostIds=(bookmarks||[]).map(row=>row.post_id);
    query=savedPostIds.length?query.in('id',savedPostIds):query.eq('id','00000000-0000-0000-0000-000000000000');
  }
  const { data: posts, error } = await query;
  if (error) { showError(error); return; }
  if (loadSequence !== feedLoadSequence) return;
  if(activeRoomSearch&&roomSearchOrder&&posts){
    posts.sort((a,b)=>(roomSearchOrder.get(a.id)??999)-(roomSearchOrder.get(b.id)??999));
  }

  // Paint the essential post content immediately. Profile, media, poll and
  // engagement details are progressively enriched below.
  postList.replaceChildren();
  postList.setAttribute('aria-busy', 'true');
  lastSeenFeedAt = Date.now();
  if (!posts?.length) {
    const empty = document.createElement('p');
    empty.className = 'empty-state';
    empty.textContent = activeRoomSearch ? 'No conversations matched your search.' : currentFeed === 'mine' ? 'You have not published any posts yet.' : currentFeed === 'explore' ? 'No posts have been suggested for Explore yet.' : 'No public posts yet. Start the conversation.';
    if($('roomSearchStatus')&&activeRoomSearch)$('roomSearchStatus').textContent='No matches for “'+activeRoomSearch+'”.';
    postList.append(empty);
    postList.setAttribute('aria-busy', 'false');
    return;
  }
  const initialFeed = document.createDocumentFragment();
  for (const post of posts) {
    const article = document.createElement('article');
    article.className = 'post card post-loading';
    article.id = 'post-' + post.id;
    const body = document.createElement('p');
    body.className = 'post-copy';
    body.textContent = post.body;
    body.dir = post.language === 'fa' ? 'rtl' : 'ltr';
    const meta = document.createElement('span');
    meta.className = 'post-loading-meta';
    meta.textContent = 'LangBlue member · ' + new Date(post.created_at).toLocaleString();
    article.append(meta, body);
    initialFeed.append(article);
  }
  postList.append(initialFeed);
  if($('roomSearchStatus')&&activeRoomSearch)$('roomSearchStatus').textContent='Showing '+posts.length+' matching conversation'+(posts.length===1?'':'s')+' from the existing room.';
  const quotedIds = [...new Set((posts || []).map(post => post.repost_of_id).filter(Boolean))];
  const authorIds = [...new Set((posts || []).map(post => post.author_id))];
  const postIds = (posts || []).map(post => post.id);
  const feedResults = await Promise.allSettled([
    quotedIds.length ? supabase.from('community_posts').select('id,author_id,body,language').in('id', quotedIds) : Promise.resolve({data:[],error:null}),
    authorIds.length ? supabase.from('community_profiles').select('id,username,display_name,public_id,bio,interests,spotify_track_url,account_type,learning_language,learning_level,blue_verified,gold_verified,avatar_path,profile_media_count,profile_visibility').in('id', authorIds) : Promise.resolve({data:[],error:null}),
    postIds.length ? supabase.from('community_post_media').select('id,post_id,storage_path,expires_at').in('post_id', postIds).gt('expires_at', new Date().toISOString()).order('created_at',{ascending:true}) : Promise.resolve({data:[],error:null}),
    currentUser && postIds.length ? supabase.rpc('community_post_engagement',{p_post_ids:postIds}) : Promise.resolve({data:[],error:null}),
    postIds.length ? supabase.from('community_polls').select('id,post_id,question,expires_at').in('post_id', postIds) : Promise.resolve({data:[],error:null}),
    currentUser && postIds.length ? supabase.rpc('community_post_reaction_stats',{p_post_ids:postIds}) : Promise.resolve({data:[],error:null}),
    currentUser && postIds.length ? supabase.rpc('community_post_social_stats',{p_post_ids:postIds}) : Promise.resolve({data:[],error:null}),
    currentUser && postIds.length ? supabase.from('community_post_bookmarks').select('post_id').eq('user_id',currentUser.id).in('post_id',postIds) : Promise.resolve({data:[],error:null}),
    currentUser && postIds.length ? supabase.from('community_post_reposts').select('post_id').eq('user_id',currentUser.id).in('post_id',postIds) : Promise.resolve({data:[],error:null}),
    currentFeed === 'explore' && currentUser ? supabase.rpc('community_personalized_feed',{p_limit:40}) : Promise.resolve({data:[],error:null})
  ]);
  const [quotedResult, profileResult, mediaResult, engagement, pollRowsResult, reactionResult, socialResult, savedResult, repostResult, rankingResult] = feedResults.map(result =>
    result.status === 'fulfilled' ? result.value : {data:[],error:result.reason}
  );
  for (const [label, result] of [['quoted posts',quotedResult],['profiles',profileResult],['media',mediaResult],['engagement',engagement],['polls',pollRowsResult],['reactions',reactionResult],['social stats',socialResult],['bookmarks',savedResult],['reposts',repostResult],['ranking',rankingResult]]) {
    if (result && result.error) console.warn('Optional feed data unavailable (' + label + '):', result.error.message);
  }
  const quotedPostMap = new Map((quotedResult.data || []).map(post => [post.id,post]));
  const profileMap = new Map((profileResult.data || []).map(profile => [profile.id,profile]));
  const postMediaMap = new Map();
  const signedMedia = await Promise.all((mediaResult.data || []).map(async media => {
    try {
      const seconds = Math.max(1,Math.min(3600,Math.floor((new Date(media.expires_at).getTime()-Date.now())/1000)));
      const signed = await supabase.storage.from('community-media').createSignedUrl(media.storage_path,seconds);
      if (signed.error) { console.warn('Could not sign community media URL:',signed.error.message); return null; }
      return {postId:media.post_id,url:signed.data.signedUrl};
    } catch (error) {
      console.warn('Community media signing request failed:',error);
      return null;
    }
  }));
  for (const item of signedMedia) { if (!item) continue; if (!postMediaMap.has(item.postId)) postMediaMap.set(item.postId,[]); postMediaMap.get(item.postId).push(item.url); }
  const engagementMap = new Map((engagement.data || []).map(row => [row.post_id,row]));
  const pollRows = pollRowsResult.data || [];
  const pollIds = pollRows.map(row => row.id);
  const pollResultsSettled = await Promise.allSettled([
    pollIds.length ? supabase.from('community_poll_options').select('id,poll_id,option_text,sort_order').in('poll_id',pollIds) : Promise.resolve({data:[],error:null}),
    currentUser && pollIds.length ? supabase.rpc('community_poll_results',{p_poll_ids:pollIds}) : Promise.resolve({data:[],error:null})
  ]);
  const [pollOptionsResult,pollResults] = pollResultsSettled.map(result =>
    result.status === 'fulfilled' ? result.value : {data:[],error:result.reason}
  );
  if (pollOptionsResult.error) console.warn('Poll options unavailable:',pollOptionsResult.error.message);
  if (pollResults.error) console.warn('Poll results unavailable:',pollResults.error.message);
  const pollOptions = pollOptionsResult.data || [];
  const pollResultRows = pollResults.data || [];
  const pollMap = new Map(pollRows.map(row => [row.post_id,{...row,options:pollOptions.filter(option => option.poll_id===row.id),results:pollResultRows.filter(item => item.poll_id===row.id)}]));
  const reactionMap = new Map();
  for (const item of (reactionResult.data || [])) { if (!reactionMap.has(item.post_id)) reactionMap.set(item.post_id,[]); reactionMap.get(item.post_id).push(item); }
  const socialMap = new Map((socialResult.data || []).map(row => [row.post_id,row]));
  const savedIds = new Set((savedResult.data || []).map(row => row.post_id));
  const repostedIds = new Set((repostResult.data || []).map(row => row.post_id));
  const orderedPosts = [...(posts || [])];
  if (currentFeed === 'explore' && currentUser && rankingResult.data && rankingResult.data.length) {
    const scoreMap = new Map(rankingResult.data.map(row => [row.post_id,Number(row.ranking_score)]));
    orderedPosts.sort((a,b) => (scoreMap.get(b.id) ?? -1) - (scoreMap.get(a.id) ?? -1));
  } else if (currentFeed === 'saved' && currentUser) {
    orderedPosts.splice(0,orderedPosts.length,...orderedPosts.filter(post => savedIds.has(post.id)));
  }
  if (loadSequence !== feedLoadSequence) return;
  postList.replaceChildren();
  if (!posts?.length) {
    const empty = document.createElement('p');
    empty.className = 'empty-state';
    empty.textContent = currentFeed === 'mine' ? 'You have not published any posts yet.' : currentFeed === 'explore' ? 'No posts have been suggested for Explore yet.' : 'No public posts yet. Start the conversation.';
    postList.append(empty);
    postList.setAttribute('aria-busy', 'false');
    return;
  }
  // Track views after the feed is visible; small batches avoid a burst of 40 RPCs.
  if (currentUser && postIds.length) {
    const idsToTrack = [...postIds];
    window.setTimeout(() => {
      (async () => {
        for (let i = 0; i < idsToTrack.length; i += 5) {
          await Promise.all(idsToTrack.slice(i,i+5).map(async id => {
            const {error:viewError} = await supabase.rpc('community_record_post_view',{p_post_id:id});
            if (viewError) console.warn('Post view tracking failed:',viewError.message);
          }));
        }
      })().catch(error => console.warn('Post view tracking failed:',error));
    },0);
  }
  for (const post of orderedPosts) {
    const profile = profileMap.get(post.author_id);
    const own = currentUser?.id === post.author_id;
    const article = document.createElement('article');
    article.className = 'post card';
    article.id = 'post-' + post.id;
    const head = document.createElement('div');
    head.className = 'post-head';
    const avatar = document.createElement('div');
    avatar.className = 'avatar avatar-green';
    avatar.textContent = (profile?.display_name || 'L').slice(0, 1).toUpperCase();
    const identity = document.createElement('div');
    identity.className = 'identity';
    const name = document.createElement('strong');
    name.textContent = (profile?.display_name || 'LangBlue member') + (profile?.gold_verified ? ' ★' : profile?.blue_verified ? ' ✓' : '');
    const handle = document.createElement('span');
    const date = new Date(post.created_at);
    handle.textContent = '@' + (profile?.username || 'member') + ' · ' + ({fa:'فارسی',en:'English',uz:'Oʻzbekcha'}[post.language] || 'English') + ' · ' + date.toLocaleString();
    identity.append(name, handle);
    head.append(avatar, identity);
    if (own && post.status === 'pending') {
      const status = document.createElement('span');
      status.className = 'status-pill pending-pill';
      status.textContent = 'Pending review';
      head.append(status);
    }
    const profileButton = document.createElement('button');
    profileButton.type = 'button'; profileButton.className = 'profile-open-button';
    profileButton.dataset.action = 'view-profile'; profileButton.dataset.userId = post.author_id;
    profileButton.textContent = 'View profile';
    identity.append(profileButton);
    const body = document.createElement('p');
    body.className = 'post-copy';
    body.textContent = post.body;
    body.dir = post.language === 'fa' ? 'rtl' : 'ltr';
    article.append(head);
    if(post.content_warning){const warning=document.createElement('p');warning.className='content-warning';warning.textContent='Content note: '+post.content_warning;article.append(warning);}
    article.append(body);
    if (post.repost_of_id) {
      const quoted = quotedPostMap.get(post.repost_of_id);
      const quoteBox = document.createElement('blockquote');
      quoteBox.className = 'quoted-post';
      const quoteLabel = document.createElement('strong');
      quoteLabel.textContent = 'Quoted research post';
      const quoteText = document.createElement('p');
      quoteText.textContent = quoted ? quoted.body.slice(0, 700) : 'The original post is no longer available.';
      quoteBox.append(quoteLabel, quoteText);
      article.append(quoteBox);
    }
    if(post.link_url){
      const link=document.createElement('a');
      link.className='embedded-link';
      try {
        const safeLink = new URL(post.link_url);
        if (safeLink.protocol !== 'https:') throw new Error('Invalid link');
        link.href = safeLink.href;
        link.target='_blank';
        link.rel='noopener noreferrer';
        link.textContent=post.link_url;
        article.append(link);
      } catch { /* Ignore malformed stored URLs. */ }
    }
    if(post.hashtags?.length){const tags=document.createElement('div');tags.className='post-hashtags';for(const value of post.hashtags){const tag=document.createElement('span');tag.textContent='#'+value;tags.append(tag);}article.append(tags);}
    const mediaUrls=postMediaMap.get(post.id)||[];
    if(mediaUrls.length)article.append(renderSlideshow(mediaUrls,'post-slideshow'));
    const poll=pollMap.get(post.id);
    if(poll){
      const pollBox=document.createElement('div');pollBox.className='community-poll';
      const question=document.createElement('strong');question.textContent=poll.question;pollBox.append(question);
      for(const option of poll.options){
        const result=poll.results.find(item=>item.option_id===option.id);
        const choice=document.createElement('button');choice.type='button';choice.className='poll-option';
        choice.dataset.action='poll-vote';choice.dataset.pollId=poll.id;choice.dataset.optionId=option.id;
        choice.textContent=option.option_text+(result?' · '+result.vote_count:'');
        if(result?.voted_by_me)choice.classList.add('is-active');
        choice.disabled=Boolean(poll.expires_at&&new Date(poll.expires_at)<new Date())||Boolean(result?.voted_by_me);
        pollBox.append(choice);
      }
      article.append(pollBox);
    }
    if (post.status === 'published') {
      const stats = engagementMap.get(post.id) || {};
      const actions = document.createElement('div'); actions.className = 'post-actions';
      const liked = Boolean(stats.liked_by_me);
      const like = makeSocialAction('like',post.id,'heart',liked?'Unlike':'Like',Number(stats.like_count||0),liked);
      like.setAttribute('aria-pressed',String(liked));
      const share = makeSocialAction('share',post.id,'send','Share');
      const suggest = document.createElement('button'); suggest.type = 'button'; suggest.className = 'action-button text-action';
      suggest.dataset.action = 'suggest'; suggest.dataset.postId = post.id;
      const suggested = Boolean(stats.suggested_by_me); if (suggested) suggest.classList.add('is-active');
      suggest.disabled = suggested; suggest.textContent = suggested ? '✓ Suggested' : '＋ Suggest for Explore · ' + Number(stats.suggestion_count || 0);
      const social=socialMap.get(post.id)||{};
      const saved=savedIds.has(post.id);
      const bookmark=makeSocialAction('bookmark',post.id,'bookmark',saved?'Remove saved post':'Save',null,saved);
      const reposted=repostedIds.has(post.id);
      const repost=makeSocialAction('repost',post.id,'repeat',reposted?'Undo repost':'Repost',Number(social.repost_count||0),reposted);
      const reply=makeSocialAction('comment',post.id,'message-circle','Comment');
      const quote=makeSocialAction('quote',post.id,'quote','Quote');
      const views=document.createElement('span');views.className='post-view-count post-view-icon';views.innerHTML=socialIcon('eye')+'<span>'+Number(social.view_count||0)+' views</span>';
      actions.append(like,reply,repost,share,bookmark,quote,suggest,views);
      if (own) {
        const remove=document.createElement('button');remove.type='button';remove.className='action-button';
        remove.dataset.action='delete-post';remove.dataset.postId=post.id;remove.textContent='Delete post';
        actions.append(remove);
      }
      const reactions=reactionMap.get(post.id)||[];
      if(reactions.length){const summary=document.createElement('span');summary.className='post-view-count';summary.textContent=reactions.map(r=>({heart:'❤️',laugh:'😂',surprised:'😮',sad:'😢',clap:'👏',sparkle:'✨'}[r.reaction_key])+' '+r.reaction_count).join(' · ');actions.append(summary);}
      if (currentUser && !own) {
        const follow = document.createElement('button'); follow.type = 'button'; follow.className = 'action-button';
        follow.dataset.action = 'follow'; follow.dataset.userId = post.author_id;
        follow.textContent = currentFollowIds.has(post.author_id) ? '✓ Following' : '+ Follow';
        const report = document.createElement('button'); report.type = 'button'; report.className = 'action-button';
        report.dataset.action = 'report'; report.dataset.postId = post.id; report.textContent = '⚑ Report';
        const block = document.createElement('button'); block.type = 'button'; block.className = 'action-button';
        block.dataset.action = 'block'; block.dataset.userId = post.author_id; block.textContent = '⊘ Block author';
        actions.append(follow, report, block);
      }
      article.append(actions);
    }
    if (own && post.status !== 'published') {
      const remove=document.createElement('button');remove.type='button';remove.className='action-button';
      remove.dataset.action='delete-post';remove.dataset.postId=post.id;remove.textContent='Delete post';
      const ownActions=document.createElement('div');ownActions.className='post-actions';ownActions.append(remove);article.append(ownActions);
    }
    postList.append(article);
  }
  postList.setAttribute('aria-busy', 'false');
}




function mediaExtension(file){
 const map={'image/jpeg':'jpg','image/png':'png','image/webp':'webp','image/gif':'gif','video/mp4':'mp4','video/webm':'webm'};
 return map[file.type]||null;
}
function renderSlideshow(urls,className){
 const box=document.createElement('div');box.className=className+' instagram-media-frame';
 const stage=document.createElement('div');stage.className='instagram-media-stage';
 const image=document.createElement('img');image.alt='Community image';image.loading='lazy';image.decoding='async';image.src=urls[0];stage.append(image);
 if(urls.length>1){
  let index=0;
  const count=document.createElement('span');count.className='instagram-media-count';count.textContent='1 / '+urls.length;
  const previous=document.createElement('button');previous.type='button';previous.className='instagram-media-arrow previous';previous.textContent='‹';previous.setAttribute('aria-label','Previous image');
  const next=document.createElement('button');next.type='button';next.className='instagram-media-arrow next';next.textContent='›';next.setAttribute('aria-label','Next image');
  const dots=document.createElement('div');dots.className='instagram-media-dots';
  const indicators=urls.map((_,i)=>{const dot=document.createElement('span');if(i===0)dot.classList.add('active');dots.append(dot);return dot;});
  const show=()=>{image.src=urls[index];count.textContent=(index+1)+' / '+urls.length;indicators.forEach((dot,i)=>dot.classList.toggle('active',i===index));};
  previous.addEventListener('click',()=>{index=(index-1+urls.length)%urls.length;show();});
  next.addEventListener('click',()=>{index=(index+1)%urls.length;show();});
  stage.append(count,previous,next,dots);
 }
 box.append(stage);
 return box;
}
function clearComposerMediaPreview(){
 composerPreviewUrls.forEach(url=>URL.revokeObjectURL(url));composerPreviewUrls=[];
 const preview=$('postMediaPreview');if(preview){preview.replaceChildren();preview.hidden=true;}
}
function renderComposerMediaPreview(){
 clearComposerMediaPreview();
 const files=Array.from($('postMediaFiles').files||[]),preview=$('postMediaPreview');
 if(!files.length)return;
 preview.hidden=false;
 if(files.length>6){const note=document.createElement('p');note.className='media-preview-note is-warning';note.textContent='Select up to six images for one post.';preview.append(note);return;}
 const allowed=['image/jpeg','image/png','image/webp','image/gif'];
 const valid=files.filter(file=>allowed.includes(file.type)&&file.size<=8*1024*1024);
 const invalid=files.length-valid.length;
 if(!valid.length){const note=document.createElement('p');note.className='media-preview-note is-warning';note.textContent='Choose JPG, PNG, WEBP or GIF images up to 8 MB each.';preview.append(note);return;}
 composerPreviewUrls=valid.map(file=>URL.createObjectURL(file));
 const shell=document.createElement('div');shell.className='composer-media-shell';
 const stage=document.createElement('div');stage.className='instagram-media-stage composer-media-stage';
 const image=document.createElement('img');image.alt='Preview of selected post image';image.src=composerPreviewUrls[0];stage.append(image);
 const count=document.createElement('span');count.className='instagram-media-count';count.textContent='1 / '+valid.length;stage.append(count);
 const thumbs=document.createElement('div');thumbs.className='composer-media-thumbs';
 composerPreviewUrls.forEach((url,index)=>{
  const thumb=document.createElement('button');thumb.type='button';thumb.className='composer-media-thumb'+(index===0?' active':'');thumb.setAttribute('aria-label','Preview image '+(index+1));
  const thumbImage=document.createElement('img');thumbImage.src=url;thumbImage.alt='';thumb.append(thumbImage);
  thumb.addEventListener('click',()=>{image.src=url;count.textContent=(index+1)+' / '+valid.length;thumbs.querySelectorAll('button').forEach((item,i)=>item.classList.toggle('active',i===index));});
  thumbs.append(thumb);
 });
 shell.append(stage,thumbs);preview.append(shell);
 if(invalid){const note=document.createElement('p');note.className='media-preview-note is-warning';note.textContent=invalid+' file(s) will be skipped. Use JPG, PNG, WEBP or GIF up to 8 MB.';preview.append(note);}
}
async function uploadProfileMedia(){
 const files=Array.from($('profileMediaFiles').files||[]);if(!files.length)return;
 const {count,error:countError}=await supabase.from('community_profile_media').select('id',{count:'exact',head:true}).eq('user_id',currentUser.id);
 if(countError){showError(countError);return;}
 if(files.length+(count||0)>3){notify('A profile can contain at most three images, GIFs or short videos.');return;}
 let firstPath=null;
 for(let i=0;i<files.length;i++){
  const file=files[i],extension=mediaExtension(file);
  if(!extension||file.size>8*1024*1024){notify('Use JPG, PNG, WEBP, GIF, MP4 or WEBM files up to 8 MB.');continue;}
  const path=currentUser.id+'/profile/'+crypto.randomUUID()+'.'+extension;
  const uploaded=await supabase.storage.from('community-media').upload(path,file,{contentType:file.type,upsert:false});
  if(uploaded.error){showError(uploaded.error);continue;}
  const inserted=await supabase.from('community_profile_media').insert({user_id:currentUser.id,storage_path:path,media_type:file.type==='image/gif'?'gif':file.type.startsWith('video/')?'video':'image',sort_order:(count||0)+i});
  if(inserted.error){await supabase.storage.from('community-media').remove([path]);showError(inserted.error);continue;}
  if(!firstPath)firstPath=path;
 }
 if(firstPath&&!currentProfile?.avatar_path){
  const updated=await supabase.from('community_profiles').update({avatar_path:firstPath}).eq('id',currentUser.id);
  if(updated.error)showError(updated.error);else currentProfile.avatar_path=firstPath;
 }
 $('profileMediaFiles').value='';
 await loadOwnProfileMedia();
}

async function loadOwnBirthday(){
 if(!currentUser)return;
 const {data,error}=await supabase.rpc('community_get_own_birthday');
 if(error){showError(error);return;}
 const row=Array.isArray(data)?data[0]:data;
 birthdayAlreadySet=Boolean(row?.birth_month&&row?.birth_day);
 $('profileBirthMonth').value=row?.birth_month||'';
 $('profileBirthDay').value=row?.birth_day||'';
 $('profileBirthMonth').disabled=birthdayAlreadySet;
 $('profileBirthDay').disabled=birthdayAlreadySet;
}
async function loadOwnProfileMedia(){
 const box=$('profileMediaManager');if(!box||!currentUser)return;box.replaceChildren();
 const {data,error}=await supabase.from('community_profile_media').select('id,storage_path,media_type,sort_order').eq('user_id',currentUser.id).order('sort_order',{ascending:true}).limit(3);
 if(error){showError(error);return;}
 const heading=document.createElement('p');heading.className='field-hint';heading.textContent=(data?.length||0)+' of 3 profile media items used';box.append(heading);
 for(const item of (data||[])){
  const row=document.createElement('div');row.className='profile-media-row';
  const label=document.createElement('span');label.textContent=item.media_type==='gif'?'Animated GIF':item.media_type==='video'?'Short video':'Image';
  const remove=document.createElement('button');remove.type='button';remove.className='secondary-button';remove.textContent='Remove';
  remove.addEventListener('click',async()=>{
   const deleted=await supabase.from('community_profile_media').delete().eq('id',item.id);
   if(deleted.error){showError(deleted.error);return;}
   const storage=await supabase.storage.from('community-media').remove([item.storage_path]);
   if(storage.error)showError(storage.error);
   if(currentProfile?.avatar_path===item.storage_path){
    const next=(data||[]).find(x=>x.id!==item.id);
    const update=await supabase.from('community_profiles').update({avatar_path:next?.storage_path||null}).eq('id',currentUser.id);
    if(update.error)showError(update.error);else currentProfile.avatar_path=next?.storage_path||null;
   }
   await loadOwnProfileMedia();
  });
  row.append(label,remove);box.append(row);
 }
}
async function uploadPostMedia(postId){
 const files=Array.from($('postMediaFiles').files||[]);if(!files.length)return;
 if(files.length>6){notify('A slideshow can contain at most six images.');return;}
 const paths=[];
 for(const file of files){
  const extension=mediaExtension(file);
  if(!extension||file.size>8*1024*1024){notify('Use JPG, PNG, WEBP or GIF files up to 8 MB.');continue;}
  const path=currentUser.id+'/posts/'+postId+'/'+crypto.randomUUID()+'.'+extension;
  const uploaded=await supabase.storage.from('community-media').upload(path,file,{contentType:file.type,upsert:false});
  if(uploaded.error){showError(uploaded.error);continue;}
  paths.push(path);
 }
 if(paths.length){
  const rows=paths.map(storage_path=>({post_id:postId,owner_id:currentUser.id,storage_path,media_type:'slideshow'}));
  const inserted=await supabase.from('community_post_media').insert(rows);
  if(inserted.error){await supabase.storage.from('community-media').remove(paths);showError(inserted.error);}
 }
}

function socialIcon(name){
 const paths={
  heart:'<path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8l1.1 1.1L12 21l7.8-7.5 1.1-1.1a5.5 5.5 0 0 0-.1-7.8Z"/>',
  'message-circle':'<path d="M21 11.5a8.4 8.4 0 0 1-9 8.4 9.2 9.2 0 0 1-4-.9L3 21l1.5-4.4a8.2 8.2 0 1 1 16.5-5.1Z"/>',
  send:'<path d="m22 2-7 20-4-9-9-4Z"/><path d="M22 2 11 13"/>',
  bookmark:'<path d="M6 4.8A1.8 1.8 0 0 1 7.8 3h8.4A1.8 1.8 0 0 1 18 4.8V21l-6-4-6 4Z"/>',
  repeat:'<path d="m17 2 4 4-4 4"/><path d="M3 11V9a3 3 0 0 1 3-3h15"/><path d="m7 22-4-4 4-4"/><path d="M21 13v2a3 3 0 0 1-3 3H3"/>',
  quote:'<path d="M3 21c3-1 5-4 5-8H3V5h8v8c0 4-3 7-8 8Zm10 0c3-1 5-4 5-8h-5V5h8v8c0 4-3 7-8 8Z"/>',
  eye:'<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>'
 };
 return '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">'+(paths[name]||'')+'</svg>';
}
function makeSocialAction(action,postId,icon,label,count=null,active=false){
 const button=document.createElement('button');button.type='button';button.className='action-button social-icon-button';
 button.dataset.action=action;button.dataset.postId=postId;button.title=label;button.setAttribute('aria-label',label);
 if(active)button.classList.add('is-active');
 button.innerHTML=socialIcon(icon)+(count!==null?'<span class="social-action-count">'+count+'</span>':'');
 return button;
}
function showReactionPicker(postId,anchor){
 const article=anchor.closest('.post');if(!article)return;
 article.querySelector('.reaction-picker')?.remove();
 const picker=document.createElement('div');picker.className='reaction-picker';picker.setAttribute('aria-label','Choose a reaction');
 const choices=[['heart','❤️'],['laugh','😂'],['surprised','😮'],['sad','😢'],['clap','👏'],['sparkle','✨']];
 for(const [key,emoji] of choices){const button=document.createElement('button');button.type='button';button.textContent=emoji;button.title=key;button.dataset.action='reaction';button.dataset.postId=postId;button.dataset.reaction=key;picker.append(button);}
 article.append(picker);
}
async function toggleReaction(postId,reaction){
 if(!currentUser){openAuth('signup');return;}
 const {data,error}=await supabase.from('community_post_reactions').select('reaction_key').eq('post_id',postId).eq('user_id',currentUser.id).eq('reaction_key',reaction).maybeSingle();
 if(error){showError(error);return;}
 const result=data?await supabase.from('community_post_reactions').delete().eq('post_id',postId).eq('user_id',currentUser.id).eq('reaction_key',reaction):await supabase.from('community_post_reactions').insert({post_id:postId,user_id:currentUser.id,reaction_key:reaction});
 if(result.error){showError(result.error);return;}await loadFeed();
}
async function searchHashtags(query){
 const box=$('hashtagResults');box.replaceChildren();const tag=query.replace(/^#/,'').toLowerCase();
 if(tag.length<1){box.textContent='Search a hashtag to find related posts.';return;}
 const {data,error}=await supabase.from('community_hashtags').select('tag').ilike('tag',tag+'%').order('tag').limit(8);
 if(error){showError(error);return;}
 if(!data?.length){box.textContent='No matching hashtags yet.';return;}
 for(const row of data){const button=document.createElement('button');button.type='button';button.className='member-name';button.textContent='#'+row.tag;button.addEventListener('click',async()=>{activeHashtag=row.tag;currentFeed='latest';await loadFeed();$('hashtagSearchInput').value='#'+row.tag;});box.append(button);}
}

async function castPollVote(pollId,optionId){
 if(!currentUser){openAuth('signup');return;}
 const {data:existing,error}=await supabase.from('community_poll_votes').select('option_id').eq('poll_id',pollId).eq('user_id',currentUser.id).maybeSingle();
 if(error){showError(error);return;}
 if(existing){const removed=await supabase.from('community_poll_votes').delete().eq('poll_id',pollId).eq('user_id',currentUser.id);if(removed.error){showError(removed.error);return;}}
 const {error:voteError}=await supabase.from('community_poll_votes').insert({poll_id:pollId,option_id:optionId,user_id:currentUser.id});
 if(voteError){showError(voteError);return;}notify('Your vote has been recorded.');await loadFeed();
}
async function toggleBookmark(postId){
 if(!currentUser){openAuth('signup');return;}
 const {data,error}=await supabase.from('community_post_bookmarks').select('post_id').eq('post_id',postId).eq('user_id',currentUser.id).maybeSingle();
 if(error){showError(error);return;}
 const result=data?await supabase.from('community_post_bookmarks').delete().eq('post_id',postId).eq('user_id',currentUser.id):await supabase.from('community_post_bookmarks').insert({post_id:postId,user_id:currentUser.id});
 if(result.error){showError(result.error);return;}notify(data?'Removed from bookmarks.':'Post saved to bookmarks.');await loadFeed();
}
async function toggleRepost(postId){
 if(!currentUser){openAuth('signup');return;}
 const {data,error}=await supabase.from('community_post_reposts').select('post_id').eq('post_id',postId).eq('user_id',currentUser.id).maybeSingle();
 if(error){showError(error);return;}
 const result=data?await supabase.from('community_post_reposts').delete().eq('post_id',postId).eq('user_id',currentUser.id):await supabase.from('community_post_reposts').insert({post_id:postId,user_id:currentUser.id});
 if(result.error){showError(result.error);return;}notify(data?'Repost removed.':'Post reposted.');await loadFeed();
}
async function loadProfileTimeline(userId,type){
 const box=$('publicProfileTimeline');if(!box)return;box.replaceChildren();let rows=[];
 if(type==='posts'){
  const {data,error}=await supabase.from('community_posts').select('body,created_at').eq('author_id',userId).eq('status','published').order('created_at',{ascending:false}).limit(30);
  if(error){showError(error);return;}rows=(data||[]).map(x=>({text:x.body,created_at:x.created_at,label:'Post'}));
 }else if(type==='reposts'){
  const {data,error}=await supabase.from('community_post_reposts').select('post_id,created_at').eq('user_id',userId).order('created_at',{ascending:false}).limit(30);
  if(error){showError(error);return;}const ids=(data||[]).map(x=>x.post_id);
  if(ids.length){const p=await supabase.from('community_posts').select('body,created_at').in('id',ids).eq('status','published');if(p.error){showError(p.error);return;}rows=(p.data||[]).map(x=>({text:x.body,created_at:x.created_at,label:'Repost'}));}
 }else{
  const {data,error}=await supabase.from('community_post_comments').select('body,created_at').eq('author_id',userId).order('created_at',{ascending:false}).limit(30);
  if(error){showError(error);return;}rows=(data||[]).map(x=>({text:x.body,created_at:x.created_at,label:'Comment'}));
 }
 if(!rows.length){const empty=document.createElement('p');empty.className='empty-state';empty.textContent='No '+type+' yet.';box.append(empty);return;}
 for(const item of rows){const row=document.createElement('div');row.className='profile-timeline-item';const meta=document.createElement('small');meta.textContent=item.label+' · '+new Date(item.created_at).toLocaleString();const content=document.createElement('p');content.textContent=item.text;row.append(meta,content);box.append(row);}
}
async function refreshFocusState(){
 if(!currentUser)return;
 if(document.visibilityState!=='visible')return;
 const {data,error}=await supabase.rpc('community_record_active_seconds');
 if(error){showError(error);return;}
 const row=Array.isArray(data)?data[0]:data;communityCooldownUntil=row?.cooldown_until||null;
 if(communityCooldownUntil&&new Date(communityCooldownUntil)>new Date()){postText.disabled=true;$('composerSubmit').disabled=true;notify('A wellbeing break is active until '+new Date(communityCooldownUntil).toLocaleTimeString()+'.');}
 else setComposerAccess();
}

async function loadPostLikeToggle(postId) {
  if (!currentUser) { openAuth('signup'); return; }
  const { data: existing, error } = await supabase.from('community_post_likes').select('post_id')
    .eq('post_id',postId).eq('user_id',currentUser.id).maybeSingle();
  if (error) { showError(error); return; }
  const result = existing
    ? await supabase.from('community_post_likes').delete().eq('post_id',postId).eq('user_id',currentUser.id)
    : await supabase.from('community_post_likes').insert({post_id:postId,user_id:currentUser.id});
  if (result.error) { showError(result.error); return; }
  await loadFeed();
}
async function suggestPostForExplore(postId) {
  if (!currentUser) { openAuth('signup'); return; }
  const { error } = await supabase.from('community_post_explore_suggestions').insert({post_id:postId,user_id:currentUser.id});
  if (error) {
    if (String(error.message).toLowerCase().includes('duplicate')) notify('You already suggested this post.');
    else showError(error);
    return;
  }
  notify('Your suggestion was added to Explore.'); await loadFeed();
}
async function sharePost(postId) {
  const url = new URL(window.location.href); url.hash = 'post-' + postId;
  const data = {title:'LangBlue',text:'A post from the LangBlue community',url:url.toString()};
  try {
    if (navigator.share) await navigator.share(data);
    else if (navigator.clipboard?.writeText) { await navigator.clipboard.writeText(url.toString()); notify('Post link copied.'); }
    else notify(url.toString());
  } catch (error) { if (error?.name !== 'AbortError') showError(error); }
}
async function loadFollowState() {
  currentFollowIds = new Set();
  if (!currentUser) return;
  const { data, error } = await supabase.from('community_follows').select('followed_id').eq('follower_id', currentUser.id);
  if (error) throw error;
  currentFollowIds = new Set((data || []).map(row => row.followed_id));
}
async function toggleFollow(userId) {
  if (!currentUser) { openAuth('signup'); return; }
  if (!userId || userId === currentUser.id) return;
  const following = currentFollowIds.has(userId);
  const result = following
    ? await supabase.from('community_follows').delete().eq('follower_id', currentUser.id).eq('followed_id', userId)
    : await supabase.from('community_follows').insert({ follower_id: currentUser.id, followed_id: userId });
  if (result.error) { showError(result.error); return; }
  if (following) currentFollowIds.delete(userId); else currentFollowIds.add(userId);
  notify(following ? 'You unfollowed this member.' : 'You are now following this member.');
  await loadFeed(); await loadNetwork(activeNetwork); await loadPeopleSuggestions();
}
async function toggleCloseFriend(userId) {
  if (!currentUser || !userId || userId === currentUser.id) return;
  const { data, error } = await supabase.from('community_close_friends').select('friend_id').eq('owner_id', currentUser.id).eq('friend_id', userId).maybeSingle();
  if (error) { showError(error); return; }
  const result = data
    ? await supabase.from('community_close_friends').delete().eq('owner_id', currentUser.id).eq('friend_id', userId)
    : await supabase.from('community_close_friends').insert({ owner_id: currentUser.id, friend_id: userId });
  if (result.error) { showError(result.error); return; }
  notify(data ? 'Removed from Close Friends.' : 'Added to your private Close Friends list.');
  await loadNetwork('close');
}
function openProfileEditor() {
  if (!currentUser) return;
  $('profileFormHeading').textContent = currentProfile ? 'Edit your profile' : 'Complete your profile';
  $('profileSaveButton').textContent = currentProfile ? 'Save changes' : 'Save profile';
  $('profileUsername').value = currentProfile?.username || currentUser.user_metadata?.username || '';
  $('profileDisplayName').value = currentProfile?.display_name || currentUser.user_metadata?.display_name || '';
  $('profileBio').value = currentProfile?.bio || '';
  $('profileInterests').value = (currentProfile?.interests || []).join(', ');
  $('profileSpotify').value = currentProfile?.spotify_track_url || '';
  $('profileAccountType').value = currentProfile?.account_type || 'learner';
  $('profileLearningLanguage').value = currentProfile?.learning_language || 'en';
  $('profileLearningLevel').value = currentProfile?.learning_level || 'A1';
  $('profileVisibility').value = currentProfile?.profile_visibility || 'public';
  $('profileDialog').showModal();
  void loadOwnProfileMedia();
  void loadOwnBirthday();
}
async function openPublicProfile(userId) {
  const { data: profile, error } = await supabase.from('community_profiles')
    .select('id,public_id,username,display_name,bio,interests,spotify_track_url,account_type,learning_language,learning_level,blue_verified,gold_verified,avatar_path,profile_media_count,profile_visibility').eq('id', userId).maybeSingle();
  if (error) { showError(error); return; }
  if (!profile) { notify('This profile is not available.'); return; }
  activePublicProfile = profile;
  $('publicProfileAvatar').textContent = (profile.display_name || 'L').slice(0,1).toUpperCase();
  $('publicProfileName').textContent = profile.display_name + (profile.gold_verified ? ' ★' : profile.blue_verified ? ' ✓' : '');
  $('publicProfileHandle').textContent = '@' + profile.username + ' · ' + profile.public_id + (profile.gold_verified ? ' · Official LangBlue' : profile.blue_verified ? ' · Verified member' : '');
  $('publicProfileBio').textContent = profile.bio || 'No biography added yet.';
  const tags = $('publicProfileInterests'); tags.replaceChildren();
  for (const interest of (profile.interests || [])) {
    const tag = document.createElement('span'); tag.className = 'interest-tag'; tag.textContent = interest; tags.append(tag);
  }
  const profileMediaBox=$('publicProfileMedia');profileMediaBox.replaceChildren();
  const {data:profileMedia,error:profileMediaError}=await supabase.from('community_profile_media').select('storage_path,sort_order,media_type').eq('user_id',userId).order('sort_order',{ascending:true}).limit(3);
  if(profileMediaError){showError(profileMediaError);return;}
  const profileUrls=[];
  for(const item of (profileMedia||[])){const signed=await supabase.storage.from('community-media').createSignedUrl(item.storage_path,3600);if(!signed.error)profileUrls.push(signed.data.signedUrl);}
  if(profileUrls.length)profileMediaBox.append(renderSlideshow(profileUrls,'profile-slideshow'));
  const spotify = $('publicProfileSpotify'); spotify.hidden = !profile.spotify_track_url;
  if (profile.spotify_track_url) spotify.href = profile.spotify_track_url;
  const [followers, following, closeFriend] = await Promise.all([
    supabase.from('community_follows').select('follower_id', {count:'exact',head:true}).eq('followed_id', userId),
    supabase.from('community_follows').select('followed_id', {count:'exact',head:true}).eq('follower_id', userId),
    currentUser && currentUser.id !== userId
      ? supabase.from('community_close_friends').select('friend_id').eq('owner_id', currentUser.id).eq('friend_id', userId).maybeSingle()
      : Promise.resolve({data:null,error:null})
  ]);
  if (followers.error || following.error || closeFriend.error) { showError(followers.error || following.error || closeFriend.error); return; }
  $('publicFollowerCount').textContent = String(followers.count || 0);
  $('publicFollowingCount').textContent = String(following.count || 0);
  const own = currentUser?.id === userId;
  $('publicFollowButton').hidden = !currentUser || own;
  $('publicFollowButton').textContent = currentFollowIds.has(userId) ? 'Unfollow' : 'Follow';
  $('publicCloseFriendButton').hidden = !currentUser || own;
  $('publicCloseFriendButton').textContent = closeFriend.data ? 'Remove Close Friend' : 'Add to Close Friends';
  $('publicBlockButton').hidden = !currentUser || own;
  $('publicProfileDialog').showModal();
  await loadProfileTimeline(userId,activeProfileTimeline);
  await loadProfileFriendSuggestions(profile);
}
async function loadNetwork(type) {
  const container = $('networkList');
  if (!currentUser) { container.innerHTML = '<p class="empty-state">Sign in to see your network.</p>'; return; }
  let profiles = [];
  if (type === 'close') {
    const { data, error } = await supabase.from('community_close_friends').select('friend_id').eq('owner_id', currentUser.id).order('created_at', {ascending:false});
    if (error) { showError(error); return; }
    const ids = (data || []).map(row => row.friend_id);
    if (ids.length) { const result = await supabase.from('community_profiles').select('id,username,display_name').in('id', ids); if (result.error) { showError(result.error); return; } profiles = result.data || []; }
  } else if (type === 'blocked') {
    const { data, error } = await supabase.from('community_blocks').select('blocked_id').eq('blocker_id', currentUser.id).order('created_at', {ascending:false});
    if (error) { showError(error); return; }
    const ids = (data || []).map(row => row.blocked_id);
    if (ids.length) { const result = await supabase.from('community_profiles').select('id,username,display_name').in('id', ids); if (result.error) { showError(result.error); return; } profiles = result.data || []; }
  } else {
    const column = type === 'followers' ? 'follower_id' : 'followed_id';
    const match = type === 'followers' ? 'followed_id' : 'follower_id';
    const { data, error } = await supabase.from('community_follows').select(column).eq(match, currentUser.id).order('created_at', {ascending:false}).limit(10);
    if (error) { showError(error); return; }
    const ids = (data || []).map(row => row[column]);
    if (ids.length) { const result = await supabase.from('community_profiles').select('id,username,display_name').in('id', ids); if (result.error) { showError(result.error); return; } profiles = result.data || []; }
  }
  container.replaceChildren();
  if (!profiles.length) { const empty = document.createElement('p'); empty.className = 'empty-state'; empty.textContent = type === 'close' ? 'Your Close Friends list is private and currently empty.' : 'No members here yet.'; container.append(empty); return; }
  for (const profile of profiles) {
    const row = document.createElement('div'); row.className = 'network-member';
    const name = document.createElement('button'); name.type = 'button'; name.className = 'member-name';
    name.textContent = profile.display_name + ' · @' + profile.username; name.addEventListener('click', () => openPublicProfile(profile.id)); row.append(name);
    if (type === 'close') { const remove = document.createElement('button'); remove.type = 'button'; remove.className = 'action-button'; remove.textContent = 'Remove'; remove.addEventListener('click', async () => { await toggleCloseFriend(profile.id); await loadNetwork('close'); }); row.append(remove); }
    else if (type === 'blocked') { const unblock = document.createElement('button'); unblock.type = 'button'; unblock.className = 'action-button'; unblock.textContent = 'Unblock'; unblock.addEventListener('click', async () => { const {error}=await supabase.from('community_blocks').delete().eq('blocker_id',currentUser.id).eq('blocked_id',profile.id); if(error)showError(error);else{notify('Member unblocked.');await loadNetwork('blocked');} }); row.append(unblock); }
    else if (type === 'following') { const unfollow = document.createElement('button'); unfollow.type = 'button'; unfollow.className = 'action-button'; unfollow.textContent = 'Unfollow'; unfollow.addEventListener('click', async () => { await toggleFollow(profile.id); }); row.append(unfollow); }
    container.append(row);
  }
}
async function refreshDiscoveryAccess() {
  discoveryAccess = { verified_age_band: null, can_discover_friends: false, can_date: false, verification_status: 'unverified' };
  if (!currentUser) return discoveryAccess;
  const { data, error } = await supabase.rpc('community_my_discovery_access');
  if (error) { console.warn('Discovery access is unavailable:', error.message); return discoveryAccess; }
  const row = Array.isArray(data) ? data[0] : data;
  if (row) discoveryAccess = row;
  return discoveryAccess;
}
function makeMemberSuggestion(person, options = {}) {
  const row = document.createElement('div'); row.className = 'directory-member social-suggestion-row';
  const identity = document.createElement('div'); identity.className = 'social-suggestion-identity';
  const name = document.createElement('button'); name.type = 'button'; name.className = 'member-name';
  name.textContent = (person.display_name || 'LangBlue member') + ' · @' + person.username;
  name.addEventListener('click', () => openPublicProfile(person.user_id));
  identity.append(name);
  if (options.shared?.length) {
    const note = document.createElement('span'); note.className = 'field-hint';
    note.textContent = options.shared.slice(0,3).join(' · ');
    identity.append(note);
  }
  const follow = document.createElement('button'); follow.type = 'button'; follow.className = 'action-button';
  follow.textContent = currentFollowIds.has(person.user_id) ? 'Following' : 'Follow';
  follow.disabled = !currentUser || currentFollowIds.has(person.user_id);
  follow.addEventListener('click', async () => { await toggleFollow(person.user_id); await loadPeopleSuggestions(); });
  row.append(identity, follow);
  return row;
}
async function loadPeopleSuggestions() {
  const container = $('peopleSuggestions');
  if (!currentUser) { container.textContent = 'Sign in to discover people.'; return; }
  if (!discoveryAccess.can_discover_friends) {
    container.textContent = discoveryAccess.verification_status === 'under_17'
      ? 'Friend discovery is unavailable for accounts under 17.'
      : 'Age verification is required before peer discovery can be enabled.';
    return;
  }
  const { data, error } = await supabase.rpc('community_friend_discovery_candidates', { p_query: null, p_limit: 5 });
  if (error) { showError(error); return; }
  container.replaceChildren();
  if (!data?.length) { container.textContent = 'No new peer suggestions yet. Add interests to your profile to improve recommendations.'; return; }
  for (const person of data) container.append(makeMemberSuggestion(person, { shared: person.shared_interests || [] }));
}
async function searchMembers(query) {
  const container = $('memberResults'); container.replaceChildren();
  if (query.length < 2) { container.textContent = 'Type at least 2 characters to search.'; return; }
  if (!currentUser || !discoveryAccess.can_discover_friends) {
    container.textContent = 'Verified peer discovery is required to search members.';
    return;
  }
  const { data, error } = await supabase.rpc('community_friend_discovery_candidates', { p_query: query, p_limit: 12 });
  if (error) { showError(error); return; }
  if (!data?.length) { container.textContent = 'No matching members in your verified peer group.'; return; }
  for (const person of data) container.append(makeMemberSuggestion(person, { shared: person.shared_interests || [] }));
}
async function loadProfileFriendSuggestions(profile) {
  const box = $('profileFriendSuggestions'), list = $('profileFriendSuggestionList');
  if (!box || !list) return;
  box.hidden = !currentUser || !discoveryAccess.can_discover_friends;
  list.replaceChildren();
  if (box.hidden) return;
  const { data, error } = await supabase.rpc('community_friend_discovery_candidates', { p_query: null, p_limit: 20 });
  if (error) { showError(error); return; }
  const interests = new Set((profile.interests || []).map(value => String(value).toLowerCase()));
  const ranked = (data || []).map(person => ({
    ...person,
    profile_shared: (person.interests || []).filter(value => interests.has(String(value).toLowerCase()))
  })).filter(person => person.user_id !== profile.id)
    .sort((a,b) => b.profile_shared.length - a.profile_shared.length);
  for (const person of ranked.slice(0,3)) list.append(makeMemberSuggestion(person, { shared: person.profile_shared }));
  if (!list.childElementCount) list.textContent = 'No additional peer suggestions yet.';
}
async function blockCommunityMember(userId) {
  if (!currentUser || !userId || userId === currentUser.id) return;
  if (!window.confirm('Block this member? They will be excluded from discovery and matching.')) return;
  const { error } = await supabase.from('community_blocks').insert({ blocker_id: currentUser.id, blocked_id: userId });
  if (error) {
    if (String(error.message || '').toLowerCase().includes('duplicate')) notify('This member is already blocked.');
    else showError(error);
    return;
  }
  notify('Member blocked. They are excluded from your peer and dating discovery.');
  if ($('publicProfileDialog')?.open) $('publicProfileDialog').close();
  await Promise.all([loadPeopleSuggestions(), loadDatingPanel(), loadFeed()]);
}
function makeDatingBlockButton(userId) {
  const button = document.createElement('button');
  button.type = 'button'; button.className = 'text-button dating-block-button'; button.textContent = 'Block';
  button.addEventListener('click', () => blockCommunityMember(userId));
  return button;
}
async function loadDatingPanel() {
  const panel = $('datingPanel'), status = $('datingAccessMessage'), toggle = $('datingOptIn'), candidatesBox = $('datingCandidates'), matchesBox = $('datingMatches');
  if (!panel || !status || !toggle || !candidatesBox || !matchesBox) return;
  panel.hidden = true;
  candidatesBox.replaceChildren(); matchesBox.replaceChildren();
  toggle.checked = false; toggle.disabled = true;
  if (!currentUser || !discoveryAccess.can_date) return;
  panel.hidden = false;
  const { data: enabled, error: statusError } = await supabase.rpc('community_dating_my_status');
  if (statusError) { showError(statusError); status.textContent = 'Dating status could not be loaded.'; return; }
  toggle.disabled = false; toggle.checked = enabled === true;
  status.textContent = 'Your profile stays private unless you enable matching. A connection is created only when interest is mutual.';
  if (!toggle.checked) {
    candidatesBox.textContent = 'Enable this option to view available connections.';
    return;
  }
  const [candidateResult, matchResult] = await Promise.all([
    supabase.rpc('community_dating_discover', { p_limit: 12 }),
    supabase.rpc('community_dating_matches')
  ]);
  if (candidateResult.error || matchResult.error) { showError(candidateResult.error || matchResult.error); return; }
  if (matchResult.data?.length) {
    const heading = document.createElement('h3'); heading.textContent = 'Mutual matches'; matchesBox.append(heading);
    for (const person of matchResult.data) {
      const row = document.createElement('div'); row.className = 'dating-member';
      const name = document.createElement('strong'); name.textContent = person.display_name + ' · @' + person.username;
      const bio = document.createElement('p'); bio.textContent = person.bio || (person.interests || []).join(' · ');
      row.append(name, bio); matchesBox.append(row);
    }
  } else matchesBox.textContent = 'No mutual matches yet.';
  if (candidateResult.data?.length) {
    const heading = document.createElement('h3'); heading.textContent = 'Discover adults'; candidatesBox.append(heading);
    for (const person of candidateResult.data) {
      const row = document.createElement('div'); row.className = 'dating-member';
      const name = document.createElement('strong'); name.textContent = person.display_name + ' · @' + person.username;
      const bio = document.createElement('p'); bio.textContent = person.bio || (person.interests || []).join(' · ');
      const like = document.createElement('button'); like.type = 'button'; like.className = 'action-button'; like.textContent = 'Like';
      like.addEventListener('click', async () => {
        like.disabled = true;
        const result = await supabase.rpc('community_dating_like', { p_target_id: person.user_id });
        if (result.error) { showError(result.error); like.disabled = false; return; }
        notify(result.data === true ? 'It is a mutual match.' : 'Like sent. Your interest stays private unless it is mutual.');
        await loadDatingPanel();
      });
      row.append(name, bio, like); candidatesBox.append(row);
    }
  } else candidatesBox.textContent = 'No eligible adult profiles are available right now.';
}

async function loadModerationQueue() {
  const panel = $('moderationPanel');
  if (!currentUser) { panel.hidden = true; return; }
  const { data: canModerate, error: roleError } = await supabase.rpc('is_community_moderator');
  if (roleError) { showError(roleError); panel.hidden = true; return; }
  if (!canModerate) { panel.hidden = true; return; }
  panel.hidden = false;
  const { data: reports, error } = await supabase.from('community_reports')
    .select('id,post_id,reason,details,created_at')
    .eq('status', 'pending').order('created_at').limit(50);
  if (error) { showError(error); return; }
  const container = $('moderationQueue');
  container.replaceChildren();
  for (const report of reports || []) {
    const row = document.createElement('div');
    row.className = 'moderation-row';
    const content = document.createElement('p');
    content.textContent = 'Report · ' + report.reason + (report.details ? ' — ' + report.details : '');
    const reviewed = document.createElement('button');
    reviewed.type = 'button'; reviewed.className = 'secondary-button'; reviewed.textContent = 'Mark reviewed';
    reviewed.addEventListener('click', async () => {
      const { error: updateError } = await supabase.from('community_reports').update({ status: 'reviewed' }).eq('id', report.id);
      if (updateError) showError(updateError); else { notify('Report marked reviewed.'); await loadModerationQueue(); }
    });
    row.append(content, reviewed);
    container.append(row);
  }
  if (!container.childElementCount) container.textContent = 'There are no pending reports.';
}
$('signupMode').addEventListener('click', () => setAuthMode('signup'));
$('loginMode').addEventListener('click', () => setAuthMode('login'));
$('resetPasswordButton').addEventListener('click', async () => {
  const email = $('authEmail').value.trim();
  if (!email) { notify('Enter your account email first.'); $('authEmail').focus(); return; }
  $('resetPasswordButton').disabled = true;
  try {
    const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: window.location.origin + window.location.pathname });
    if (error) throw error;
    notify('If this email belongs to an account, a recovery link has been sent.');
  } catch (error) { showError(error); }
  finally { $('resetPasswordButton').disabled = false; }
});
$('passwordRecoveryForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  const password = $('recoveryPassword').value;
  const confirmation = $('recoveryPasswordConfirm').value;
  if (password.length < 12) { notify('Use at least 12 characters for your new password.'); return; }
  if (password !== confirmation) { notify('The passwords do not match.'); return; }
  $('recoverySubmit').disabled = true;
  try {
    const { error } = await supabase.auth.updateUser({ password });
    if (error) throw error;
    $('passwordRecoveryDialog').close();
    $('passwordRecoveryForm').reset();
    notify('Your password has been updated.');
  } catch (error) { showError(error); }
  finally { $('recoverySubmit').disabled = false; }
});
$('signInPrompt').addEventListener('click', () => openAuth('signup'));
$('authForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  const email = $('authEmail').value.trim();
  const password = $('authPassword').value;
  $('authSubmit').disabled = true;
  try {
    if (authMode === 'signup') {
      const username = $('authUsername').value.trim().toLowerCase();
      const displayName = $('authDisplayName').value.trim();
      if (!/^[a-z0-9_]{3,24}$/.test(username)) throw new Error('Username must be 3–24 characters: lowercase letters, numbers or underscores.');
      if (displayName.length < 1 || displayName.length > 60) throw new Error('Display name must be between 1 and 60 characters.');
      const { data, error } = await supabase.auth.signUp({
        email, password,
        options: { data: { username, display_name: displayName, account_type: $('authAccountType').value, learning_language: $('authLearningLanguage').value, learning_level: $('authLearningLevel').value } }
      });
      if (error) throw error;
      if (!data.session) {
        $('authMessage').textContent = 'Check your email for the verification link. After verifying, return here and sign in to accept the community agreement.';
        return;
      }
      authDialog.close();
      await refreshSession(data.session);
    } else {
      const { data, error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) throw error;
      authDialog.close();
      await refreshSession(data.session);
    }
  } catch (error) { showError(error); }
  finally { $('authSubmit').disabled = false; }
});
$('rulesForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  if (!$('agreeRules').checked || !currentUser) return;
  const { error } = await supabase.from('community_policy_acceptances').insert({
    user_id: currentUser.id, policy_version: POLICY_VERSION
  });
  if (error && !String(error.message).toLowerCase().includes('duplicate')) { showError(error); return; }
  rulesDialog.close();
  try { await ensureProfile(currentUser); await loadFeed(); }
  catch (profileError) { showError(profileError); }
});
$('profileForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  if (!currentUser) return;
  const username = $('profileUsername').value.trim().toLowerCase();
  const displayName = $('profileDisplayName').value.trim();
  const birthdayMonth=$('profileBirthMonth').value;
  const birthdayDay=$('profileBirthDay').value;
  if((birthdayMonth&&!birthdayDay)||(!birthdayMonth&&birthdayDay)){notify('Enter both birthday month and day, or leave both empty.');return;}
  if (!/^[a-z0-9_]{3,24}$/.test(username)) { notify('Username must be 3–24 lowercase letters, numbers or underscores.'); return; }
  const interests = $('profileInterests').value.split(',').map(item => item.trim()).filter(Boolean).slice(0, 12);
  const spotify = $('profileSpotify').value.trim() || null;
  if (spotify && !/^https:\/\/open\.spotify\.com\/track\/[A-Za-z0-9]+(?:\?.*)?$/.test(spotify)) { notify('Please use a valid Spotify track link.'); return; }
  const payload = { username, display_name: displayName, bio: $('profileBio').value.trim(), interests, spotify_track_url: spotify, account_type: $('profileAccountType').value, learning_language: $('profileLearningLanguage').value, learning_level: $('profileLearningLevel').value, profile_visibility: $('profileVisibility').value };
  const saveQuery = currentProfile
    ? supabase.from('community_profiles').update(payload).eq('id', currentUser.id)
    : supabase.from('community_profiles').insert({ id: currentUser.id, ...payload });
  const { data, error } = await saveQuery.select('id,public_id,username,display_name,bio,interests,spotify_track_url,account_type,learning_language,learning_level,blue_verified,gold_verified,avatar_path,profile_media_count,profile_visibility').single();
  if (error) {
    const isUsernameConflict = error.code === '23505'
      && (String(error.message || '').includes('community_profiles_username_ci_uq')
        || String(error.details || '').includes('community_profiles_username_ci_uq'));
    if (isUsernameConflict) {
      notify('That username is already taken. Please choose another one.');
      $('profileUsername').focus();
      return;
    }
    showError(error);
    return;
  }
  currentProfile = data;
  if(!birthdayAlreadySet&&birthdayMonth&&birthdayDay){
    const birthdaySave=await supabase.rpc('community_set_own_birthday',{p_month:Number(birthdayMonth),p_day:Number(birthdayDay)});
    if(birthdaySave.error)showError(birthdaySave.error);else{birthdayAlreadySet=true;$('profileBirthMonth').disabled=true;$('profileBirthDay').disabled=true;}
  }
  await uploadProfileMedia();
  $('profileFormHeading').textContent = 'Edit your profile';
  $('profileSaveButton').textContent = 'Save changes';
  profileDialog.close();
  setComposerAccess();
  notify('Profile saved. You can now use the community.');
  await Promise.all([loadFeed(), loadNetwork(activeNetwork), loadPeopleSuggestions()]);
});
$('postMediaFiles').addEventListener('change',renderComposerMediaPreview);
$('composer').addEventListener('submit', async (event) => {
  event.preventDefault();
  if (!currentUser || !currentProfile) { openAuth('signup'); return; }
  const body = postText.value.trim();
  if (!body) return;
  if (($('postMediaFiles').files||[]).length > 6) { notify('Choose no more than six images for one post.'); return; }
  if (!$('researchAttestation')?.checked) { notify('Please accept responsibility for the content of this post before publishing.'); return; }
  const language = $('postLanguage').value;
  if (!['en','fa','uz'].includes(language)) { notify('Choose Persian, English or Uzbek for your post.'); return; }
  $('composerSubmit').disabled = true;
  const wordCount=body.split(/\s+/).filter(Boolean).length;
  const wordLimit=currentCommunityPaid?5000:1200;
  if(wordCount>wordLimit){notify('Your current plan allows up to '+wordLimit+' words per post.');$('composerSubmit').disabled=false;return;}
  const linkUrl=$('postLink').value.trim()||null;
  if(linkUrl){let parsedLink;try{parsedLink=new URL(linkUrl);}catch{}if(!parsedLink||parsedLink.protocol!=='https:'){notify('Only secure HTTPS links can be embedded.');$('composerSubmit').disabled=false;return;}}
  const hashtags=[...new Set((($('postHashtags').value+' '+body).match(/#[\p{L}\p{N}_]+/gu)||[]).map(tag=>tag.slice(1).toLowerCase()))].slice(0,12);
  const {data:createdPost,error}=await supabase.from('community_posts').insert({
    author_id:currentUser.id,body,language,status:'published',link_url:linkUrl,
    content_warning:$('postWarning').value.trim()||null,hashtags
  }).select('id').single();
  $('composerSubmit').disabled = false;
  if (error) { showError(error); return; }
  if(createdPost?.id)await uploadPostMedia(createdPost.id);
  if($('postPollToggle').checked&&createdPost?.id){
    const options=[1,2,3,4].map(i=>$('pollOption'+i).value.trim()).filter(Boolean);
    if($('pollQuestion').value.trim()&&options.length>=2){
      const poll=await supabase.from('community_polls').insert({post_id:createdPost.id,question:$('pollQuestion').value.trim()}).select('id').single();
      if(!poll.error){const optionRows=options.map((option_text,sort_order)=>({poll_id:poll.data.id,option_text,sort_order}));const saved=await supabase.from('community_poll_options').insert(optionRows);if(saved.error)notify('Post published, but poll options could not be saved.');}
      else notify('Post published, but the poll could not be created.');
    }else notify('Post published; add a poll question and at least two options next time.');
  }
  postText.value='';$('postLink').value='';$('postHashtags').value='';$('postWarning').value='';$('postMediaFiles').value='';clearComposerMediaPreview();$('researchAttestation').checked=false;
  $('postPollToggle').checked=false;$('pollFields').hidden=true;
  ['pollQuestion','pollOption1','pollOption2','pollOption3','pollOption4'].forEach(id=>$(id).value='');
  $('counter').textContent='0 words / 1200';
  notify('Your post is now published. You are responsible for its content.');
  currentFeed = 'mine';
  document.querySelectorAll('.tab').forEach(tab => {
    const active = tab.dataset.feed === 'mine';
    tab.classList.toggle('active', active);
    tab.setAttribute('aria-selected', String(active));
  });
  await loadFeed();
});
$('postText').addEventListener('input', () => {
  const words=postText.value.trim().split(/\s+/).filter(Boolean).length;
  $('counter').textContent=words+' words / '+(currentCommunityPaid?5000:1200);
});
postList.addEventListener('pointerdown',event=>{
 const button=event.target.closest('[data-action="like"]');if(!button)return;
 const postId=button.dataset.postId;reactionPickerOpened=false;
 likeHoldTimer=window.setTimeout(()=>{reactionPickerOpened=true;showReactionPicker(postId,button);},450);
});
['pointerup','pointercancel','pointerleave'].forEach(name=>postList.addEventListener(name,()=>{if(likeHoldTimer){window.clearTimeout(likeHoldTimer);likeHoldTimer=null;}}));
postList.addEventListener('click', async (event) => {
  const button = event.target.closest('[data-action]');
  if (!button) return;
  if (button.dataset.action === 'view-profile') { await openPublicProfile(button.dataset.userId); return; }
  if (button.dataset.action === 'follow') { await toggleFollow(button.dataset.userId); return; }
  if (button.dataset.action === 'like') { if(reactionPickerOpened){reactionPickerOpened=false;return;} button.classList.add('like-pop'); await loadPostLikeToggle(button.dataset.postId); return; }
  if(button.dataset.action==='reaction'){await toggleReaction(button.dataset.postId,button.dataset.reaction);return;}
  if(button.dataset.action==='bookmark'){await toggleBookmark(button.dataset.postId);return;}
  if(button.dataset.action==='repost'){await toggleRepost(button.dataset.postId);return;}
  if(button.dataset.action==='comment'){
    if(!currentUser){openAuth('signup');return;}
    activeCommentPost=button.dataset.postId;
    activeThreadSearch='';
    $('threadSearchInput').value='';
    $('commentBody').value='';
    $('replyResearchAttestation').checked=false;
    $('threadLiveStatus').textContent='Connecting to the room…';
    $('commentDialog').showModal();
    await loadCommentThread(activeCommentPost);
    await joinCommentRoom(activeCommentPost);
    return;
  }
  if(button.dataset.action==='quote'){
    if(!currentUser){openAuth('signup');return;}
    activeQuotePost=button.dataset.postId;
    $('quoteBody').value='';
    $('quoteDialog').showModal();
    return;
  }
  if(button.dataset.action==='delete-post'){
    if(!currentUser || !window.confirm('Remove this post from the community?'))return;
    const {error}=await supabase.from('community_posts')
      .update({status:'removed',deleted_at:new Date().toISOString()})
      .eq('id',button.dataset.postId).eq('author_id',currentUser.id);
    if(error){showError(error);return;}
    notify('Your post has been removed.');
    await loadFeed();
    return;
  }
  if(button.dataset.action==='poll-vote'){await castPollVote(button.dataset.pollId,button.dataset.optionId);return;}
  if (button.dataset.action === 'suggest') { await suggestPostForExplore(button.dataset.postId); return; }
  if (button.dataset.action === 'share') { await sharePost(button.dataset.postId); return; }
  if (button.dataset.action === 'report') {
    activeReportPost = button.dataset.postId;
    reportDialog.showModal();
    return;
  }
  if (button.dataset.action === 'block') {
    if (!currentUser) { openAuth('signup'); return; }
    const blockedId = button.dataset.userId;
    if (!blockedId || blockedId === currentUser.id) return;
    const { error } = await supabase.from('community_blocks').insert({
      blocker_id: currentUser.id, blocked_id: blockedId
    });
    if (error) {
      if (String(error.message).toLowerCase().includes('duplicate')) notify('This member is already blocked.');
      else showError(error);
      return;
    }
    notify('Member blocked. Their posts will no longer appear in your feed.');
    await loadFeed();
  }
});
$('reportForm').addEventListener('submit', async (event) => {
  if (event.submitter?.value !== 'report') return;
  event.preventDefault();
  if (!currentUser || !activeReportPost) { reportDialog.close(); openAuth('signup'); return; }
  const { error } = await supabase.from('community_reports').insert({
    reporter_id: currentUser.id,
    post_id: activeReportPost,
    reason: $('reportReason').value,
    details: $('reportDetails').value.trim()
  });
  if (error) {
    if (String(error.message).toLowerCase().includes('duplicate')) notify('You have already reported this post.');
    else showError(error);
  } else notify('Report sent privately to the moderation queue. Reports do not automatically punish anyone.');
  reportDialog.close();
  activeReportPost = null;
  $('reportDetails').value = '';
});
let roomSearchTimer=null;
function prepareRoomSearch(value){
  activeRoomSearch=String(value||'').trim().replace(/\s+/g,' ').slice(0,120);
  if(activeRoomSearch){
    currentFeed='latest';
    document.querySelectorAll('.tab').forEach(tab=>{
      const active=tab.dataset.feed==='latest';
      tab.classList.toggle('active',active);
      tab.setAttribute('aria-selected',String(active));
    });
  }
  activeHashtag=null;
  $('clearRoomSearch').hidden=!activeRoomSearch;
  $('roomSearchStatus').textContent=activeRoomSearch
    ? 'Searching posts and replies by phrase and keyword relevance…'
    : 'Search the existing room, including replies, without sending your text to an external search service.';
}
$('roomSearchForm').addEventListener('submit',async event=>{
  event.preventDefault();
  if(roomSearchTimer){clearTimeout(roomSearchTimer);roomSearchTimer=null;}
  const value=$('roomSearchInput').value.trim();
  if(value.length===1){
    $('roomSearchStatus').textContent='Type at least two characters to search posts and replies.';
    return;
  }
  prepareRoomSearch(value);
  await loadFeed();
});
$('roomSearchInput').addEventListener('input',()=>{
  if(roomSearchTimer){clearTimeout(roomSearchTimer);roomSearchTimer=null;}
  const value=$('roomSearchInput').value.trim();
  if(value.length===1){
    $('roomSearchStatus').textContent='Type at least two characters to search posts and replies.';
    return;
  }
  roomSearchTimer=setTimeout(async()=>{
    roomSearchTimer=null;
    if(value===activeRoomSearch)return;
    prepareRoomSearch(value);
    await loadFeed();
  },320);
});
$('clearRoomSearch').addEventListener('click',async()=>{
  if(roomSearchTimer){clearTimeout(roomSearchTimer);roomSearchTimer=null;}
  $('roomSearchInput').value='';
  prepareRoomSearch('');
  await loadFeed();
});
$('analyzePostText').addEventListener('click',()=>{
  const value=$('postText').value.trim();
  if(!value){notify('Write a little text before analyzing it.');return;}
  renderTextInsights('postInsights',analyzeConversationText(value));
});
$('postText').addEventListener('input',()=>{if(!$('postText').value.trim())$('postInsights').hidden=true;});
$('memberSearch').addEventListener('input', async () => { await searchMembers($('memberSearch').value.trim()); });
$('datingOptIn').addEventListener('change', async () => {
  if (!currentUser || !discoveryAccess.can_date) { $('datingOptIn').checked = false; return; }
  const enabled = $('datingOptIn').checked;
  $('datingOptIn').disabled = true;
  const { error } = await supabase.rpc('community_dating_set_enabled', { p_enabled: enabled });
  if (error) { $('datingOptIn').checked = !enabled; showError(error); }
  else notify(enabled ? 'Optional matching is enabled.' : 'Optional matching is paused and your likes were cleared.');
  await loadDatingPanel();
});
$('hashtagSearchInput').addEventListener('input',async()=>{await searchHashtags($('hashtagSearchInput').value.trim());});
if($('redeemCommunityCode')) $('redeemCommunityCode').addEventListener('click',async()=>{
 if(!currentUser){openAuth('signup');return;}
 const code=$('communityPlanCode').value.trim();if(!code){notify('Enter your PX activation code.');return;}
 $('redeemCommunityCode').disabled=true;
 const {data,error}=await supabase.rpc('community_redeem_plan_code',{p_code:code});
 $('redeemCommunityCode').disabled=false;
 if(error){showError(error);return;}
 currentCommunityPaid=true;$('communityPlanCode').value='';
 const expiry=data?.[0]?.expires_at||data?.expires_at;
 notify('Community plan activated'+(expiry?' until '+new Date(expiry).toLocaleDateString():'.'));
 await loadFeed();
});
$('postPollToggle').disabled=true;
$('postPollToggle').closest('label')?.setAttribute('hidden','');
async function leaveCommentRoom(){
  if(commentTypingTimer){clearTimeout(commentTypingTimer);commentTypingTimer=null;}
  if(commentRefreshTimer){clearTimeout(commentRefreshTimer);commentRefreshTimer=null;}
  if(commentPollTimer){clearInterval(commentPollTimer);commentPollTimer=null;}
  const channel=activeCommentChannel;activeCommentChannel=null;
  if(channel)await supabase.removeChannel(channel);
  if($('threadTypingStatus'))$('threadTypingStatus').textContent='';
}
function updateThreadPresence(){
  if(!activeCommentChannel||!currentUser)return;
  const states=activeCommentChannel.presenceState();
  const peers=Object.values(states).flat();
  const typing=peers.some(peer=>peer.user_id!==currentUser.id&&peer.typing);
  if($('threadTypingStatus'))$('threadTypingStatus').textContent=typing?'A member is typing…':'';
}
async function setThreadTyping(typing){
  if(!activeCommentChannel||!currentUser)return;
  try{await activeCommentChannel.track({user_id:currentUser.id,typing:Boolean(typing),updated_at:Date.now()});}
  catch(error){console.warn('Room presence unavailable:',error?.message||error);}
}
async function joinCommentRoom(postId){
  await leaveCommentRoom();
  if(!currentUser)return;
  const channel=supabase.channel('langblue-public-room:'+postId,{config:{presence:{key:currentUser.id}}});
  activeCommentChannel=channel;
  channel
    .on('postgres_changes',{event:'INSERT',schema:'public',table:'community_post_comments',filter:'post_id=eq.'+postId},()=>{
      if(commentRefreshTimer)clearTimeout(commentRefreshTimer);
      commentRefreshTimer=setTimeout(()=>{if(activeCommentPost===postId)void loadCommentThread(postId);},180);
    })
    .on('presence',{event:'sync'},updateThreadPresence)
    .subscribe(async status=>{
      if($('threadLiveStatus'))$('threadLiveStatus').textContent=status==='SUBSCRIBED'?'Live room connected':status==='CHANNEL_ERROR'?'Live updates unavailable; checking periodically…':'Connecting to the room…';
      if(status==='SUBSCRIBED')await setThreadTyping(false);
    });
  commentPollTimer=setInterval(()=>{
    if(activeCommentPost===postId&&document.visibilityState==='visible')void loadCommentThread(postId);
  },15000);
}
function analyzeConversationText(text){
  const source=String(text||'');
  const words=source.toLocaleLowerCase().match(/[\p{L}\p{N}]{3,}/gu)||[];
  const stop=new Set(['the','and','for','that','with','this','from','have','your','you','are','was','were','but','not','what','when','where','which','will','would','about','into','their','they','them','then','there','here','من','برای','این','آن','است','های','که','با','به','را','از','در','می','شود','کرد','اما','اگر','بود']);
  const counts=new Map();
  for(const word of words){if(!stop.has(word))counts.set(word,(counts.get(word)||0)+1);}
  const topics=[...new Set(source.match(/#[\p{L}\p{N}_-]{2,40}/gu)||[])].slice(0,8);
  const links=[...new Set(source.match(/https?:\/\/[^\s<>()]+/g)||[])].slice(0,4);
  const keywords=[...counts.entries()].sort((a,b)=>b[1]-a[1]).slice(0,5).map(([word])=>word);
  const language=/[\u0600-\u06FF]/.test(source)?'Persian-script content':'Latin-script content';
  const wordCount=source.trim()?source.trim().split(/\s+/).length:0;
  return {words:wordCount,minutes:Math.max(1,Math.ceil(wordCount/180)),language,topics,links,keywords};
}
function renderTextInsights(targetId,analysis){
  const panel=$(targetId);if(!panel)return;
  panel.replaceChildren();
  const add=(label,items)=>{
    if(!items.length)return;
    const row=document.createElement('p');const strong=document.createElement('strong');strong.textContent=label+': ';
    const value=document.createElement('span');value.textContent=items.join(' · ');
    row.append(strong,value);panel.append(row);
  };
  const summary=document.createElement('p');
  summary.textContent=analysis.words+' words · about '+analysis.minutes+' min · '+analysis.language+' · analyzed on this device';
  panel.append(summary);add('Topics',analysis.topics);add('Links',analysis.links);add('Key terms',analysis.keywords);
  panel.hidden=false;
}
function renderCommentRows(){
  const box=$('commentThread');if(!box)return;
  box.replaceChildren();
  const needle=activeThreadSearch.trim().toLocaleLowerCase();
  const rows=activeCommentRows.filter(row=>!needle||row.body.toLocaleLowerCase().includes(needle));
  if(!rows.length){box.textContent=needle?'No replies match this search.':'No replies yet. Start the discussion.';return;}
  const names=activeCommentNames;
  for(const row of rows){
    const item=document.createElement('div');item.className='comment-thread-item';
    const author=document.createElement('strong');author.textContent=names.get(row.author_id)||'Member';
    const body=document.createElement('p');body.textContent=row.body;
    const time=document.createElement('time');time.textContent=new Date(row.created_at).toLocaleString();
    item.append(author,body,time);box.append(item);
  }
}
$('cancelComment').addEventListener('click',()=>{$('commentDialog').close();$('replyResearchAttestation').checked=false;});
$('commentDialog').addEventListener('close',async()=>{activeCommentPost=null;await leaveCommentRoom();if($('threadLiveStatus'))$('threadLiveStatus').textContent='Room closed';});
$('threadSearchInput').addEventListener('input',()=>{
  activeThreadSearch=$('threadSearchInput').value.trim();renderCommentRows();
});
$('commentBody').addEventListener('input',()=>{
  if(!activeCommentChannel)return;
  void setThreadTyping(true);
  if(commentTypingTimer)clearTimeout(commentTypingTimer);
  commentTypingTimer=setTimeout(()=>void setThreadTyping(false),1600);
});
$('structureReply').addEventListener('click',()=>{
  const area=$('commentBody');
  const scaffold='Point:\nEvidence or example:\nQuestion for the room:';
  if(!area.value.trim())area.value=scaffold;
  else if(!area.value.includes('Evidence or example:'))area.value+='\\n\\n'+scaffold;
  area.focus();
});
async function loadCommentThread(postId) {
  const box=$('commentThread');if(!box)return;
  box.replaceChildren();
  const {data,error}=await supabase.from('community_post_comments')
    .select('author_id,body,created_at').eq('post_id',postId).order('created_at',{ascending:true}).limit(60);
  if(error){showError(error);return;}
  activeCommentRows=data||[];
  const ids=[...new Set(activeCommentRows.map(row=>row.author_id))];
  const profiles=ids.length?await supabase.from('community_profiles').select('id,username,display_name').in('id',ids):{data:[],error:null};
  if(profiles.error){showError(profiles.error);return;}
  activeCommentNames=new Map((profiles.data||[]).map(row=>[row.id,row.display_name||row.username||'Member']));
  renderCommentRows();
  const analysis=analyzeConversationText(activeCommentRows.map(row=>row.body).join('\\n'));
  renderTextInsights('threadInsights',analysis);
}
$('commentForm').addEventListener('submit',async event=>{
  event.preventDefault();
  if(!currentUser||!activeCommentPost)return;
  const body=$('commentBody').value.trim();
  if(!body)return;
  if(!$('replyResearchAttestation').checked){notify('Please confirm that your reply follows the independent research community rules.');return;}
  const submit=$('commentForm').querySelector('button[type="submit"]');submit.disabled=true;
  const {error}=await supabase.from('community_post_comments').insert({
    post_id:activeCommentPost,author_id:currentUser.id,body
  });
  submit.disabled=false;
  if(error){showError(error);return;}
  $('commentBody').value='';
  $('replyResearchAttestation').checked=false;
  void setThreadTyping(false);
  notify('Reply published.');
  await loadCommentThread(activeCommentPost);
});
$('cancelQuote').addEventListener('click',()=>{$('quoteDialog').close();$('quoteResearchAttestation').checked=false;activeQuotePost=null;});
$('quoteForm').addEventListener('submit',async event=>{
  event.preventDefault();
  if(!currentUser||!activeQuotePost)return;
  const body=$('quoteBody').value.trim();
  if(!body){notify('Add your own text before quoting this post.');return;}
  if(!$('quoteResearchAttestation').checked){notify('Confirm that your quote text follows the research-only rules.');return;}
  const wordCount=body.split(/\s+/).filter(Boolean).length;
  const wordLimit=currentCommunityPaid?5000:1200;
  if(wordCount>wordLimit){notify('Your current plan allows up to '+wordLimit+' words per quote.');return;}
  const original=await supabase.from('community_posts').select('language').eq('id',activeQuotePost).maybeSingle();
  if(original.error||!original.data){showError(original.error||new Error('Original post is unavailable.'));return;}
  const {error}=await supabase.from('community_posts').insert({
    author_id:currentUser.id,body,language:original.data.language,status:'published',repost_of_id:activeQuotePost
  });
  if(error){showError(error);return;}
  $('quoteDialog').close();$('quoteBody').value='';$('quoteResearchAttestation').checked=false;activeQuotePost=null;
  notify('Quote repost published.');
  await loadFeed();
});
document.querySelectorAll('[data-profile-timeline]').forEach(tab=>tab.addEventListener('click',async()=>{
 activeProfileTimeline=tab.dataset.profileTimeline;document.querySelectorAll('[data-profile-timeline]').forEach(t=>t.classList.toggle('active',t===tab));
 if(activePublicProfile)await loadProfileTimeline(activePublicProfile.id,activeProfileTimeline);
}));
$('showNewPosts').addEventListener('click',async()=>{$('newPostsBubble').hidden=true;currentFeed='latest';await loadFeed();window.scrollTo({top:0,behavior:'smooth'});});
$('themeSelect').addEventListener('change',()=>applyTheme($('themeSelect').value));
document.querySelectorAll('[data-feed-link]').forEach(link=>link.addEventListener('click',async()=>{
  currentFeed=link.dataset.feedLink;
  document.querySelectorAll('.tab').forEach(tab=>{const active=tab.dataset.feed===currentFeed;tab.classList.toggle('active',active);tab.setAttribute('aria-selected',String(active));});
  await loadFeed();
}));
document.querySelectorAll('[data-network-link]').forEach(link=>link.addEventListener('click',async()=>{
  activeNetwork=link.dataset.networkLink;
  document.querySelectorAll('.network-tab').forEach(tab=>tab.classList.toggle('active',tab.dataset.network===activeNetwork));
  await loadNetwork(activeNetwork);
}));
$('privacySettingsLink').addEventListener('click',()=>{if(currentUser)openProfileEditor();else openAuth('login');});
$('editProfileButton').addEventListener('click', () => openProfileEditor());
$('closeProfileDialog').addEventListener('click', () => profileDialog.close());
$('accountButton').addEventListener('click', () => { if (!currentUser) openAuth('signup'); else openProfileEditor(); });
$('signOutButton').addEventListener('click', async () => {
  const { error } = await supabase.auth.signOut();
  if (error) showError(error); else { profileDialog.close(); notify('You have signed out.'); await refreshSession(null); }
});
$('closeProfileView').addEventListener('click', () => $('publicProfileDialog').close());
$('publicFollowButton').addEventListener('click', async () => { if (activePublicProfile) { await toggleFollow(activePublicProfile.id); await openPublicProfile(activePublicProfile.id); } });
$('publicCloseFriendButton').addEventListener('click', async () => { if (activePublicProfile) { await toggleCloseFriend(activePublicProfile.id); await openPublicProfile(activePublicProfile.id); } });
$('publicBlockButton').addEventListener('click', async () => { if (activePublicProfile) await blockCommunityMember(activePublicProfile.id); });
document.querySelectorAll('.network-tab').forEach(tab => tab.addEventListener('click', async () => {
  activeNetwork = tab.dataset.network;
  document.querySelectorAll('.network-tab').forEach(item => item.classList.toggle('active', item === tab));
  await loadNetwork(activeNetwork);
}));
document.querySelectorAll('.tab').forEach(tab => tab.addEventListener('click', async () => {
  currentFeed = tab.dataset.feed;
  activeHashtag=null;
  document.querySelectorAll('.tab').forEach(item => {
    const active = item === tab;
    item.classList.toggle('active', active);
    item.setAttribute('aria-selected', String(active));
  });
  await loadFeed();
}));
supabase.auth.onAuthStateChange((event, session) => {
  if (event === 'PASSWORD_RECOVERY' && !$('passwordRecoveryDialog').open) $('passwordRecoveryDialog').showModal();

  // Token refresh is handled internally by supabase-js. Do not reload the
  // entire community when only the access token changes.
  if (event === 'TOKEN_REFRESHED') {
    currentUser = session?.user || null;
    return;
  }

  // INITIAL_SESSION is the single source of truth for startup session state.
  // Avoid a parallel getSession() call, which can trigger a second refresh.
  if (!['INITIAL_SESSION', 'SIGNED_IN', 'SIGNED_OUT', 'USER_UPDATED', 'PASSWORD_RECOVERY'].includes(event)) return;
  window.setTimeout(() => { void refreshSession(session).catch(showError); }, 0);
});
applyTheme((()=>{try{return localStorage.getItem('langblue-theme')||'light';}catch{return 'light';}})());
function applyEyeComfort(){const active=new Date().getHours()>=19;document.documentElement.classList.toggle('eye-comfort',active);$('comfortShieldNote').hidden=!active;}
applyEyeComfort();window.setInterval(applyEyeComfort,60000);
window.setInterval(async()=>{if(currentUser&&document.visibilityState==='visible')await refreshFocusState();},60000);
let lastSeenFeedAt=Date.now();
window.addEventListener('focus',async()=>{
 if(!currentUser)return;
 const {count,error}=await supabase.from('community_posts').select('id',{count:'exact',head:true}).eq('status','published').gt('created_at',new Date(lastSeenFeedAt).toISOString());
 if(!error&&count>0){$('showNewPosts').textContent=count+' new posts · Go to top';$('newPostsBubble').hidden=false;}
});
// The INITIAL_SESSION auth event initializes the page without a competing getSession() call.
setComposerAccess();
