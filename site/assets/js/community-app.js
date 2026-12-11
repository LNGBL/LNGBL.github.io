import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.120.0';

const SUPABASE_URL = 'https://ocxeyponzzcvlrvwndji.supabase.co';
const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_Ciwi3i81I-1_h-rtFF5Djw_ZPthKnRg';
const POLICY_VERSION = '2026-12-10';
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
let currentFollowIds = new Set();
let activePublicProfile = null;
let activeNetwork = 'following';
let stickerHoldTimer = null;
let heldLikeButton = null;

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
function setComposerAccess() {
  const enabled = Boolean(currentUser && currentProfile);
  postText.disabled = !enabled;
  $('postLanguage').disabled = !enabled;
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
    .select('id,public_id,username,display_name,bio,interests,spotify_track_url,language_role,language_level,media_paths')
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
  if (!profileDialog.open) profileDialog.showModal();
  if (usernameTaken) notify('That username is already taken. Please choose another one.');
  setComposerAccess();
  return false;
}
async function refreshSession(session) {
  currentUser = session?.user || null;
  currentProfile = null;
  if (!currentUser) {
    currentFollowIds = new Set();
    currentFeed = 'latest';
    document.querySelectorAll('.tab').forEach(tab => { const active = tab.dataset.feed === 'latest'; tab.classList.toggle('active', active); tab.setAttribute('aria-selected', String(active)); });
    setComposerAccess();
    await loadFeed();
    await loadNetwork(activeNetwork);
    await loadPeopleSuggestions();
    return;
  }
  const { data: acceptance, error } = await supabase
    .from('community_policy_acceptances')
    .select('policy_version')
    .eq('user_id', currentUser.id)
    .eq('policy_version', POLICY_VERSION)
    .maybeSingle();
  if (error) throw error;
  if (!acceptance) {
    setComposerAccess();
    if (!rulesDialog.open) rulesDialog.showModal();
    await loadFeed();
    return;
  }
  await ensureProfile(currentUser);
  await loadFollowState();
  await loadFeed();
  await loadNetwork(activeNetwork);
  await loadPeopleSuggestions();
  await loadModerationQueue();
}
async function renderPoll(post, article) {
  if (!post.poll_question || !Array.isArray(post.poll_options) || post.poll_options.length < 2) return;
  const panel = document.createElement('section'); panel.className = 'poll-card';
  const heading = document.createElement('strong'); heading.textContent = post.poll_question; panel.append(heading);
  if (!currentUser) {
    const hint = document.createElement('p'); hint.textContent = 'Sign in to vote and see poll results.'; panel.append(hint);
    article.append(panel); return;
  }
  const result = await supabase.rpc('community_poll_results', {p_post_id:post.id});
  if (result.error) { console.warn('Poll results unavailable:', result.error.message); return; }
  const rows = result.data || [];
  const total = rows.reduce((sum,row)=>sum+Number(row.vote_count||0),0);
  rows.forEach(row => {
    const button = document.createElement('button'); button.type = 'button'; button.className = 'poll-option';
    const count = Number(row.vote_count||0), percent = total ? Math.round(count*100/total) : 0;
    button.textContent = row.option_text + (total ? ' · '+percent+'% ('+count+')' : '');
    button.setAttribute('aria-pressed',String(Boolean(row.selected_by_me)));
    if (row.selected_by_me) button.classList.add('is-selected');
    button.addEventListener('click', async () => {
      const {error} = await supabase.from('community_poll_votes').upsert(
        {post_id:post.id,user_id:currentUser.id,option_index:Number(row.option_index)},
        {onConflict:'post_id,user_id'}
      );
      if (error) showError(error); else { notify('Your vote was recorded.'); await loadFeed(); }
    });
    panel.append(button);
  });
  const foot = document.createElement('small'); foot.textContent = total+' votes'; panel.append(foot);
  article.append(panel);
}
async function renderComments(post, article, count) {
  const toggle = document.createElement('button'); toggle.type='button'; toggle.className='action-button';
  toggle.textContent='Comment · '+Number(count||0);
  const area = document.createElement('section'); area.className='comments-panel'; area.hidden=true;
  const list = document.createElement('div'); list.className='comments-list';
  const form = document.createElement('form'); form.className='comment-form';
  const field = document.createElement('textarea'); field.maxLength=1200; field.required=true; field.rows=2; field.placeholder='Write a constructive comment…';
  const submit = document.createElement('button'); submit.type='submit'; submit.className='secondary-button'; submit.textContent='Send';
  form.append(field,submit); area.append(list);
  toggle.addEventListener('click', async () => {
    if (!currentUser) { openAuth('login'); return; }
    area.hidden=!area.hidden;
    if (!area.hidden) {
      const result=await supabase.from('community_comments').select('id,author_id,body,created_at').eq('post_id',post.id).order('created_at',{ascending:true}).limit(40);
      if (result.error) { showError(result.error); return; }
      list.replaceChildren();
      for (const comment of result.data||[]) {
        const p=document.createElement('p'); p.textContent=comment.body;
        const small=document.createElement('small'); small.textContent=new Date(comment.created_at).toLocaleString();
        const item=document.createElement('article'); item.className='comment-item'; item.append(p,small); list.append(item);
      }
      if (!list.childElementCount) list.textContent='No comments yet.';
      if (!form.isConnected) area.append(form);
    }
  });
  form.addEventListener('submit',async event=>{
    event.preventDefault(); const value=field.value.trim(); if(!value) return;
    submit.disabled=true;
    const {error}=await supabase.from('community_comments').insert({post_id:post.id,author_id:currentUser.id,body:value});
    submit.disabled=false;
    if(error){showError(error);return;}
    field.value=''; notify('Comment added.'); await loadFeed();
  });
  article.append(toggle,area);
}
async function loadFeed() {
  let query = supabase.from('community_posts')
    .select('id,author_id,body,language,status,created_at,link_url,content_note,poll_question,poll_options')
    .in('status', ['published', 'pending'])
    .order('created_at', { ascending: false })
    .limit(40);
  if (currentFeed === 'mine' && currentUser) query = query.eq('author_id', currentUser.id);
  if (currentFeed === 'saved') {
    if (!currentUser) { openAuth('login'); return; }
    const saved = await supabase.from('community_post_bookmarks').select('post_id').eq('user_id', currentUser.id);
    if (saved.error) { showError(saved.error); return; }
    const savedIds = (saved.data || []).map(row => row.post_id);
    if (!savedIds.length) {
      postList.replaceChildren();
      const empty = document.createElement('p'); empty.className = 'empty-state'; empty.textContent = 'Your saved posts will appear here.';
      postList.append(empty); return;
    }
    query = query.in('id', savedIds);
  }
  const { data: posts, error } = await query;
  if (error) { showError(error); return; }
  const authorIds = [...new Set((posts || []).map(post => post.author_id))];
  let profiles = [];
  if (authorIds.length) {
    const result = await supabase.from('community_profiles')
      .select('id,username,display_name,public_id,bio,interests,spotify_track_url')
      .in('id', authorIds);
    if (result.error) { showError(result.error); return; }
    profiles = result.data || [];
  }
  const profileMap = new Map(profiles.map(profile => [profile.id, profile]));
  const postIds = (posts || []).map(post => post.id);
  if (currentUser && postIds.length) {
    const viewRows = (posts || []).filter(post => post.status === 'published' && post.author_id !== currentUser.id)
      .map(post => ({ post_id: post.id, viewer_id: currentUser.id }));
    if (viewRows.length) {
      const viewed = await supabase.from('community_post_views').upsert(viewRows, { onConflict: 'post_id,viewer_id', ignoreDuplicates: true });
      if (viewed.error) console.warn('View count update skipped:', viewed.error.message);
    }
  }
  const engagement = currentUser && postIds.length
    ? await supabase.rpc('community_post_engagement', { p_post_ids: postIds })
    : { data: [], error: null };
  if (engagement.error) { showError(engagement.error); return; }
  const engagementMap = new Map((engagement.data || []).map(row => [row.post_id, row]));
  const orderedPosts = [...(posts || [])];
  if (currentFeed === 'latest' && currentProfile?.language_level) {
    orderedPosts.sort((a,b) => {
      const aMatch = profileMap.get(a.author_id)?.language_level === currentProfile.language_level ? 0 : 1;
      const bMatch = profileMap.get(b.author_id)?.language_level === currentProfile.language_level ? 0 : 1;
      return aMatch - bMatch || (new Date(b.created_at) - new Date(a.created_at));
    });
  }
  if (currentFeed === 'explore') {
    const recommended = orderedPosts.filter(post =>
      post.status === 'published' && Number(engagementMap.get(post.id)?.suggestion_count || 0) > 0
    );
    orderedPosts.splice(0, orderedPosts.length, ...recommended);
    orderedPosts.sort((x,y) =>
      (Number(engagementMap.get(y.id)?.suggestion_count || 0)-Number(engagementMap.get(x.id)?.suggestion_count || 0)) ||
      (new Date(y.created_at)-new Date(x.created_at))
    );
  }
  postList.replaceChildren();
  if (!posts?.length) {
    const empty = document.createElement('p');
    empty.className = 'empty-state';
    empty.textContent = currentFeed === 'mine' ? 'You have not published any posts yet.' : currentFeed === 'explore' ? 'No posts have been suggested for Explore yet.' : currentFeed === 'saved' ? 'Your saved posts will appear here.' : 'No public posts yet. Start the conversation.';
    postList.append(empty);
    return;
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
    name.textContent = profile?.display_name || 'LangBlue member';
    const handle = document.createElement('span');
    const date = new Date(post.created_at);
    handle.textContent = '@' + (profile?.username || 'member') + ' · ' + (post.language === 'fa' ? 'فارسی' : 'English') + ' · ' + date.toLocaleString();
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
    if (post.language === 'fa') body.dir = 'rtl';
    article.append(head, body);
    if (post.status === 'published') {
      const stats = engagementMap.get(post.id) || {};
      const actions = document.createElement('div'); actions.className = 'post-actions';
      const like = document.createElement('button'); like.type = 'button'; like.className = 'action-button';
      like.dataset.action = 'like'; like.dataset.postId = post.id;
      const liked = Boolean(stats.liked_by_me); like.setAttribute('aria-pressed', String(liked));
      if (liked) like.classList.add('is-active');
      like.textContent = (liked ? '♥ Liked' : '♡ Like') + ' · ' + Number(stats.like_count || 0);
      const share = document.createElement('button'); share.type = 'button'; share.className = 'action-button';
      share.dataset.action = 'share'; share.dataset.postId = post.id; share.textContent = '↗ Share';
      const suggest = document.createElement('button'); suggest.type = 'button'; suggest.className = 'action-button';
      suggest.dataset.action = 'suggest'; suggest.dataset.postId = post.id;
      const suggested = Boolean(stats.suggested_by_me); if (suggested) suggest.classList.add('is-active');
      suggest.disabled = suggested; suggest.textContent = suggested ? '✓ Suggested' : '＋ Suggest for Explore · ' + Number(stats.suggestion_count || 0);
      const views = document.createElement('span'); views.className = 'post-metric'; views.textContent = '◉ ' + Number(stats.view_count || 0) + ' views';
      const repost = document.createElement('button'); repost.type = 'button'; repost.className = 'action-button';
      repost.dataset.action = 'repost'; repost.dataset.postId = post.id;
      const reposted = Boolean(stats.reposted_by_me); if (reposted) repost.classList.add('is-active');
      repost.textContent = (reposted ? '✓ Reposted' : '↻ Repost') + ' · ' + Number(stats.repost_count || 0);
      const bookmark = document.createElement('button'); bookmark.type = 'button'; bookmark.className = 'action-button';
      bookmark.dataset.action = 'bookmark'; bookmark.dataset.postId = post.id;
      const saved = Boolean(stats.bookmarked_by_me); if (saved) bookmark.classList.add('is-active');
      bookmark.textContent = saved ? '★ Saved' : '☆ Save';
      actions.append(like, share, suggest, repost, bookmark, views);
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
      await renderPoll(post, article);
      await renderComments(post, article, stats.comment_count);
    }
    if (post.link_url) {
      const link = document.createElement('a'); link.className='post-embed-link';
      link.href = post.link_url; link.target='_blank'; link.rel='noopener noreferrer';
      link.textContent = '↗ ' + new URL(post.link_url).hostname; article.append(link);
    }
    if (post.content_note) {
      const note=document.createElement('p'); note.className='post-content-note'; note.textContent='Content note: '+post.content_note; article.append(note);
    }
    postList.append(article);
  }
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
async function toggleBookmark(postId) {
  if (!currentUser) { openAuth('login'); return; }
  const { data: existing, error } = await supabase.from('community_post_bookmarks').select('post_id')
    .eq('post_id', postId).eq('user_id', currentUser.id).maybeSingle();
  if (error) { showError(error); return; }
  const result = existing
    ? await supabase.from('community_post_bookmarks').delete().eq('post_id', postId).eq('user_id', currentUser.id)
    : await supabase.from('community_post_bookmarks').insert({ post_id: postId, user_id: currentUser.id });
  if (result.error) { showError(result.error); return; }
  notify(existing ? 'Removed from saved posts.' : 'Post saved privately to your account.');
  await loadFeed();
}
async function toggleRepost(postId) {
  if (!currentUser) { openAuth('login'); return; }
  const { data: existing, error } = await supabase.from('community_post_reposts').select('post_id')
    .eq('post_id', postId).eq('user_id', currentUser.id).maybeSingle();
  if (error) { showError(error); return; }
  const result = existing
    ? await supabase.from('community_post_reposts').delete().eq('post_id', postId).eq('user_id', currentUser.id)
    : await supabase.from('community_post_reposts').insert({ post_id: postId, user_id: currentUser.id });
  if (result.error) { showError(result.error); return; }
  notify(existing ? 'Repost removed.' : 'Post reposted to your profile.');
  await loadFeed();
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
  $('profileLanguageRole').value = currentProfile?.language_role || currentUser.user_metadata?.language_role || 'learner';
  $('profileLanguageLevel').value = currentProfile?.language_level || currentUser.user_metadata?.language_level || 'B1';
  $('profileMedia').value = '';
  renderProfileMediaPreview(currentProfile?.media_paths || []);
  $('profileDialog').showModal();
}
async function openPublicProfile(userId) {
  const { data: profile, error } = await supabase.from('community_profiles')
    .select('id,public_id,username,display_name,bio,interests,spotify_track_url,language_role,language_level,media_paths').eq('id', userId).maybeSingle();
  if (error) { showError(error); return; }
  if (!profile) { notify('This profile is not available.'); return; }
  activePublicProfile = profile;
  $('publicProfileAvatar').textContent = (profile.display_name || 'L').slice(0,1).toUpperCase();
  $('publicProfileName').textContent = profile.display_name;
  $('publicProfileHandle').textContent = '@' + profile.username + ' · ' + profile.public_id + ' · ' + (profile.language_role === 'teacher' ? 'Teacher' : 'Learner') + ' · ' + (profile.language_level || 'B1');
  $('publicProfileBio').textContent = profile.bio || 'No biography added yet.';
  const mediaWrap = $('publicProfileMedia'); mediaWrap.replaceChildren();
  for (const path of (profile.media_paths || []).slice(0,3)) {
    const url = supabase.storage.from('langblue-profile-media').getPublicUrl(path).data.publicUrl;
    const isVideo = /\.(mp4|webm)$/i.test(path);
    const media = document.createElement(isVideo ? 'video' : 'img');
    media.src = url; media.controls = isVideo; media.loading = 'lazy';
    media.alt = 'Profile media'; mediaWrap.append(media);
  }
  const tags = $('publicProfileInterests'); tags.replaceChildren();
  for (const interest of (profile.interests || [])) {
    const tag = document.createElement('span'); tag.className = 'interest-tag'; tag.textContent = interest; tags.append(tag);
  }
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
  $('publicProfileDialog').showModal();
  await loadProfileActivity(userId, 'posts');
}
async function loadProfileActivity(userId, type = 'posts') {
  const container = $('publicProfileActivity');
  if (!container) return;
  container.replaceChildren();
  let rows = [];
  if (type === 'posts') {
    const result = await supabase.from('community_posts').select('id,body,created_at')
      .eq('author_id', userId).eq('status', 'published').order('created_at', { ascending: false }).limit(20);
    if (result.error) { showError(result.error); return; }
    rows = result.data || [];
  } else if (type === 'reposts') {
    const result = await supabase.from('community_post_reposts').select('post_id,created_at')
      .eq('user_id', userId).order('created_at', { ascending: false }).limit(20);
    if (result.error) { showError(result.error); return; }
    const ids = (result.data || []).map(row => row.post_id);
    if (ids.length) {
      const posts = await supabase.from('community_posts').select('id,body,created_at')
        .in('id', ids).eq('status', 'published');
      if (posts.error) { showError(posts.error); return; }
      rows = posts.data || [];
    }
  } else {
    const result = await supabase.from('community_comments').select('id,body,created_at')
      .eq('author_id', userId).order('created_at', { ascending: false }).limit(20);
    if (result.error) {
      const empty = document.createElement('p'); empty.className = 'muted-copy';
      empty.textContent = 'Comment activity will appear after the comments database migration is applied.';
      container.append(empty); return;
    }
    rows = result.data || [];
  }
  if (!rows.length) {
    const empty = document.createElement('p'); empty.className = 'muted-copy';
    empty.textContent = type === 'comments' ? 'No public comments yet.' : 'Nothing to show here yet.';
    container.append(empty); return;
  }
  for (const row of rows) {
    const item = document.createElement('article'); item.className = 'profile-activity-item';
    const body = document.createElement('p'); body.textContent = row.body || '';
    const date = document.createElement('small'); date.textContent = new Date(row.created_at).toLocaleDateString();
    item.append(body, date); container.append(item);
  }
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
    const { data, error } = await supabase.from('community_follows').select(column).eq(match, currentUser.id).order('created_at', {ascending:false});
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
async function loadPeopleSuggestions() {
  const container = $('peopleSuggestions');
  if (!currentUser) { container.textContent = 'Sign in to discover people followed by members you follow.'; return; }
  const { data: first, error: firstError } = await supabase.from('community_follows').select('followed_id').eq('follower_id',currentUser.id);
  if (firstError) { showError(firstError); return; }
  const followed = [...new Set((first||[]).map(row=>row.followed_id))];
  if (!followed.length) { container.textContent = 'Follow a few members to discover their communities.'; return; }
  const { data: second, error: secondError } = await supabase.from('community_follows').select('followed_id').in('follower_id',followed).limit(100);
  if (secondError) { showError(secondError); return; }
  const candidates = [...new Set((second||[]).map(row=>row.followed_id))].filter(id=>id!==currentUser.id&&!currentFollowIds.has(id));
  if (!candidates.length) { container.textContent = 'No new network suggestions yet.'; return; }
  const { data: people, error } = await supabase.from('community_profiles').select('id,username,display_name').in('id',candidates).limit(30);
  if (error) { showError(error); return; }
  const picks = [...(people||[])].sort(()=>Math.random()-.5).slice(0,5);
  container.replaceChildren();
  if (!picks.length) { container.textContent = 'No new network suggestions yet.'; return; }
  for (const person of picks) {
    const row=document.createElement('div'); row.className='directory-member';
    const name=document.createElement('button'); name.type='button'; name.className='member-name'; name.textContent=person.display_name+' · @'+person.username;
    name.addEventListener('click',()=>openPublicProfile(person.id));
    const follow=document.createElement('button'); follow.type='button'; follow.className='action-button'; follow.textContent='Follow';
    follow.addEventListener('click',async()=>{await toggleFollow(person.id);await loadPeopleSuggestions();});
    row.append(name,follow); container.append(row);
  }
}
async function searchMembers(query) {
  const container = $('memberResults'); container.replaceChildren();
  if (query.length < 2) { container.textContent = 'Type at least 2 characters to search.'; return; }
  const { data, error } = await supabase.from('community_profiles').select('id,username,display_name').ilike('username', '%' + query + '%').limit(12);
  if (error) { showError(error); return; }
  const members = (data || []).filter(member => member.id !== currentUser?.id);
  if (!members.length) { container.textContent = 'No matching members found.'; return; }
  for (const member of members) {
    const row = document.createElement('div'); row.className = 'directory-member';
    const open = document.createElement('button'); open.type = 'button'; open.className = 'member-name'; open.textContent = member.display_name + ' · @' + member.username;
    open.addEventListener('click', () => openPublicProfile(member.id));
    const follow = document.createElement('button'); follow.type = 'button'; follow.className = 'action-button'; follow.textContent = currentFollowIds.has(member.id) ? 'Following' : 'Follow'; follow.disabled = !currentUser;
    follow.addEventListener('click', async () => { await toggleFollow(member.id); await searchMembers(query); });
    row.append(open, follow); container.append(row);
  }
}

async function loadModerationQueue() {
  const panel = $('moderationPanel');
  if (!currentUser) { panel.hidden = true; return; }
  const { data: canModerate, error: roleError } = await supabase.rpc('is_community_moderator');
  if (roleError) { showError(roleError); panel.hidden = true; return; }
  if (!canModerate) { panel.hidden = true; return; }
  panel.hidden = false;
  const [postsResult, reportsResult] = await Promise.all([
    supabase.from('community_posts').select('id,author_id,body,language,created_at').eq('status', 'pending').order('created_at').limit(50),
    supabase.from('community_reports').select('id,post_id,reason,details,created_at').eq('status', 'pending').order('created_at').limit(50)
  ]);
  if (postsResult.error) { showError(postsResult.error); return; }
  if (reportsResult.error) { showError(reportsResult.error); return; }
  const container = $('moderationQueue');
  container.replaceChildren();
  for (const post of postsResult.data || []) {
    const row = document.createElement('div');
    row.className = 'moderation-row';
    const content = document.createElement('p');
    content.textContent = post.body;
    const approve = document.createElement('button');
    approve.type = 'button'; approve.className = 'secondary-button'; approve.textContent = 'Approve';
    approve.addEventListener('click', () => moderatePost(post.id, 'published'));
    const remove = document.createElement('button');
    remove.type = 'button'; remove.className = 'secondary-button'; remove.textContent = 'Reject';
    remove.addEventListener('click', () => moderatePost(post.id, 'rejected'));
    row.append(content, approve, remove);
    container.append(row);
  }
  for (const report of reportsResult.data || []) {
    const row = document.createElement('div');
    row.className = 'moderation-row';
    const content = document.createElement('p');
    content.textContent = 'Report · ' + report.reason + (report.details ? ' — ' + report.details : '');
    const reviewed = document.createElement('button');
    reviewed.type = 'button'; reviewed.className = 'secondary-button'; reviewed.textContent = 'Mark reviewed';
    reviewed.addEventListener('click', async () => {
      const { error } = await supabase.from('community_reports').update({ status: 'reviewed' }).eq('id', report.id);
      if (error) showError(error); else { notify('Report marked reviewed.'); await loadModerationQueue(); }
    });
    row.append(content, reviewed);
    container.append(row);
  }
  if (!container.childElementCount) container.textContent = 'The moderation queue is clear.';
}
async function moderatePost(id, status) {
  const { error } = await supabase.from('community_posts').update({ status }).eq('id', id);
  if (error) { showError(error); return; }
  notify(status === 'published' ? 'Post approved.' : 'Post rejected.');
  await loadFeed();
  await loadModerationQueue();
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
        options: { data: { username, display_name: displayName, language_role: $('languageRole').value, language_level: $('languageLevel').value } }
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
  if (!/^[a-z0-9_]{3,24}$/.test(username)) { notify('Username must be 3–24 lowercase letters, numbers or underscores.'); return; }
  const interests = $('profileInterests').value.split(',').map(item => item.trim()).filter(Boolean).slice(0, 12);
  const spotify = $('profileSpotify').value.trim() || null;
  if (spotify && !/^https:\/\/open\.spotify\.com\/track\/[A-Za-z0-9]+(?:\?.*)?$/.test(spotify)) { notify('Please use a valid Spotify track link.'); return; }
  const payload = {
    username, display_name: displayName, bio: $('profileBio').value.trim(), interests, spotify_track_url: spotify,
    language_role: $('profileLanguageRole').value, language_level: $('profileLanguageLevel').value
  };
  const selectedMedia = [...($('profileMedia').files || [])];
  if (selectedMedia.length + (currentProfile?.media_paths || []).length > 3) {
    notify('Your profile can contain up to 3 media items in total.'); return;
  }
  const uploadedPaths = [];
  try {
    for (const file of selectedMedia) {
      if (file.size > 15 * 1024 * 1024) throw new Error('Each profile media file must be 15 MB or smaller.');
      if (!['image/jpeg','image/png','image/webp','image/gif','video/mp4','video/webm'].includes(file.type)) throw new Error('Use JPG, PNG, WebP, GIF, MP4 or WebM files.');
      const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '-').slice(-80) || 'media';
      const path = currentUser.id + '/' + crypto.randomUUID() + '-' + safeName;
      const upload = await supabase.storage.from('langblue-profile-media').upload(path, file, {contentType:file.type,upsert:false});
      if (upload.error) throw upload.error;
      uploadedPaths.push(path);
    }
  } catch (uploadError) {
    if (uploadedPaths.length) await supabase.storage.from('langblue-profile-media').remove(uploadedPaths);
    showError(uploadError); return;
  }
  payload.media_paths = [...(currentProfile?.media_paths || []), ...uploadedPaths];
  const saveQuery = currentProfile
    ? supabase.from('community_profiles').update(payload).eq('id', currentUser.id)
    : supabase.from('community_profiles').insert({ id: currentUser.id, ...payload });
  const { data, error } = await saveQuery.select('id,public_id,username,display_name,bio,interests,spotify_track_url,language_role,language_level,media_paths').single();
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
  $('profileFormHeading').textContent = 'Edit your profile';
  $('profileSaveButton').textContent = 'Save changes';
  profileDialog.close();
  setComposerAccess();
  notify('Profile saved. You can now use the community.');
  await Promise.all([loadFeed(), loadNetwork(activeNetwork), loadPeopleSuggestions()]);
});
$('composer').addEventListener('submit', async (event) => {
  event.preventDefault();
  if (!currentUser || !currentProfile) { openAuth('signup'); return; }
  const body = postText.value.trim();
  if (!body) return;
  const pollOpen = $('pollToggle').getAttribute('aria-expanded') === 'true';
  const pollQuestion = $('pollQuestion').value.trim();
  const pollOptions = [$('pollOptionOne').value.trim(), $('pollOptionTwo').value.trim()].filter(Boolean);
  const linkUrl = $('postLink').value.trim();
  if (pollOpen && (!pollQuestion || pollOptions.length < 2)) { notify('Complete the poll question and both options.'); return; }
  if (linkUrl && (!/^https:\/\//i.test(linkUrl) || linkUrl.length > 500)) { notify('Use a valid HTTPS link.'); return; }
  $('composerSubmit').disabled = true;
  const { error } = await supabase.from('community_posts').insert({
    author_id: currentUser.id,
    body,
    language: $('postLanguage').value,
    link_url: $('postLink').value.trim() || null,
    content_note: $('contentWarning').checked ? ($('contentNoteText').value.trim() || 'Content note') : null,
    poll_question: $('pollToggle').getAttribute('aria-expanded') === 'true' ? ($('pollQuestion').value.trim() || null) : null,
    poll_options: $('pollToggle').getAttribute('aria-expanded') === 'true'
      ? [$('pollOptionOne').value.trim(), $('pollOptionTwo').value.trim()].filter(Boolean)
      : []
  });
  if (!error && $('pollToggle').getAttribute('aria-expanded') === 'true') {
    const question = $('pollQuestion').value.trim();
    const options = [$('pollOptionOne').value.trim(), $('pollOptionTwo').value.trim()].filter(Boolean);
    if (question && options.length < 2) {
      notify('A poll needs a question and at least two options.');
      return;
    }
  }
  $('composerSubmit').disabled = false;
  if (error) { showError(error); return; }
  postText.value = '';
  $('postLink').value = '';
  $('pollQuestion').value = '';
  $('pollOptionOne').value = '';
  $('pollOptionTwo').value = '';
  $('contentNoteText').value = '';
  $('contentWarning').checked = false;
  $('contentNote').hidden = true;
  $('pollPanel').hidden = true; $('pollToggle').setAttribute('aria-expanded','false');
  $('linkPanel').hidden = true; $('linkToggle').setAttribute('aria-expanded','false');
  $('counter').textContent = '0 / 1200';
  notify('Published. You are responsible for your post; members can report content afterwards.');
  currentFeed = 'mine';
  document.querySelectorAll('.tab').forEach(tab => {
    const active = tab.dataset.feed === 'mine';
    tab.classList.toggle('active', active);
    tab.setAttribute('aria-selected', String(active));
  });
  await loadFeed();
});
$('postText').addEventListener('input', () => {
  $('counter').textContent = postText.value.length + ' / 1200';
});
postList.addEventListener('pointerdown', event => {
  const button = event.target.closest('[data-action="like"]');
  if (!button) return;
  heldLikeButton = button;
  stickerHoldTimer = window.setTimeout(() => {
    if (!heldLikeButton || !heldLikeButton.isConnected) return;
    heldLikeButton.dataset.longPressTriggered = 'true';
    const article = heldLikeButton.closest('.post');
    if (!article || article.querySelector('.sticker-picker')) return;
    const picker = document.createElement('div'); picker.className = 'sticker-picker';
    picker.setAttribute('aria-label', 'Quick reactions');
    for (const [symbol, label] of [['✨','Spark'],['🌿','Calm'],['💡','Idea'],['👏','Applause'],['☕','Coffee'],['📚','Reading']]) {
      const choice = document.createElement('button'); choice.type = 'button';
      choice.dataset.action = 'sticker'; choice.dataset.symbol = symbol; choice.title = label;
      choice.textContent = symbol; picker.append(choice);
    }
    article.append(picker);
  }, 3000);
});
function clearStickerHold() {
  if (stickerHoldTimer) window.clearTimeout(stickerHoldTimer);
  stickerHoldTimer = null; heldLikeButton = null;
}
postList.addEventListener('pointerup', clearStickerHold);
postList.addEventListener('pointercancel', clearStickerHold);
postList.addEventListener('pointerleave', clearStickerHold);
postList.addEventListener('click', async (event) => {
  const button = event.target.closest('[data-action]');
  if (!button) return;
  if (button.dataset.action === 'sticker') {
    const article = button.closest('.post');
    const picker = article?.querySelector('.sticker-picker');
    if (picker) picker.remove();
    if (article) {
      let reaction = article.querySelector('.post-reaction');
      if (!reaction) { reaction = document.createElement('span'); reaction.className = 'post-reaction'; article.append(reaction); }
      reaction.textContent = (reaction.textContent ? reaction.textContent + ' ' : 'Quick reaction: ') + button.dataset.symbol;
    }
    return;
  }
  if (button.dataset.action === 'view-profile') { await openPublicProfile(button.dataset.userId); return; }
  if (button.dataset.action === 'follow') { await toggleFollow(button.dataset.userId); return; }
  if (button.dataset.action === 'like') { if (button.dataset.longPressTriggered === 'true') { delete button.dataset.longPressTriggered; return; } await loadPostLikeToggle(button.dataset.postId); return; }
  if (button.dataset.action === 'suggest') { await suggestPostForExplore(button.dataset.postId); return; }
  if (button.dataset.action === 'share') { await sharePost(button.dataset.postId); return; }
  if (button.dataset.action === 'bookmark') { await toggleBookmark(button.dataset.postId); return; }
  if (button.dataset.action === 'repost') { await toggleRepost(button.dataset.postId); return; }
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
$('memberSearch').addEventListener('input', async () => { await searchMembers($('memberSearch').value.trim()); });
$('themeSelect').addEventListener('change',()=>applyTheme($('themeSelect').value));
function checkWellbeingPrompts() {
  const card=$('wellbeingCard'); if(!card) return;
  const now=Date.now();
  let started=now, snooze=0, lastBreak=0;
  try {
    started=Number(sessionStorage.getItem('langblue-session-start') || now);
    if(!sessionStorage.getItem('langblue-session-start')) sessionStorage.setItem('langblue-session-start',String(now));
    snooze=Number(sessionStorage.getItem('langblue-wellbeing-snooze')||0);
    lastBreak=Number(sessionStorage.getItem('langblue-last-break')||0);
  } catch {}
  const evening=new Date().getHours()>=19;
  const dueForBreak=now-started>=5*60*60*1000 && now-lastBreak>=60*60*1000;
  if(evening) document.documentElement.classList.add('eye-comfort');
  else document.documentElement.classList.remove('eye-comfort');
  if(now<snooze) { card.hidden=true; return; }
  if(evening) {
    $('wellbeingMessage').textContent='It is after 19:00. Eye-comfort mode is on; consider lowering screen brightness and taking a screen break.';
    $('dismissWellbeing').textContent='Keep eye-comfort mode on';
    card.hidden=false;
  } else if(dueForBreak) {
    $('wellbeingMessage').textContent='You have been active for about five hours. Take a short break, stretch gently, and rest your eyes if you wish.';
    $('dismissWellbeing').textContent='I took a break';
    card.hidden=false;
  } else card.hidden=true;
}
$('dismissWellbeing').addEventListener('click',()=>{
  try { sessionStorage.setItem('langblue-last-break',String(Date.now())); sessionStorage.setItem('langblue-wellbeing-snooze',String(Date.now()+30*60*1000)); } catch {}
  $('wellbeingCard').hidden=true;
});
$('dismissWellbeingNow').addEventListener('click',()=>{
  try { sessionStorage.setItem('langblue-wellbeing-snooze',String(Date.now()+30*60*1000)); } catch {}
  $('wellbeingCard').hidden=true;
});
checkWellbeingPrompts();
window.setInterval(checkWellbeingPrompts,60000);
function toggleComposerPanel(buttonId, panelId) {
  const button = $(buttonId), panel = $(panelId);
  button.addEventListener('click', () => {
    const opening = panel.hidden;
    panel.hidden = !opening;
    button.setAttribute('aria-expanded', String(opening));
  });
}
toggleComposerPanel('pollToggle', 'pollPanel');
toggleComposerPanel('linkToggle', 'linkPanel');
$('contentWarning').addEventListener('change', () => {
  $('contentNote').hidden = !$('contentWarning').checked;
});
function renderProfileMediaPreview(paths = []) {
  const preview=$('profileMediaPreview'); preview.replaceChildren();
  for (const path of paths.slice(0,3)) {
    const url=supabase.storage.from('langblue-profile-media').getPublicUrl(path).data.publicUrl;
    const media=document.createElement(/\.(mp4|webm)$/i.test(path)?'video':'img');
    media.src=url; media.controls=media.tagName==='VIDEO'; media.alt='Saved profile media'; preview.append(media);
  }
}
$('profileMedia').addEventListener('change', () => {
  const input = $('profileMedia'), preview = $('profileMediaPreview');
  preview.replaceChildren();
  const files = [...(input.files || [])];
  if (files.length > 3) {
    notify('Choose up to 3 profile media items.');
    input.value = '';
    return;
  }
  for (const file of files) {
    if (!file.type.startsWith('image/') && !file.type.startsWith('video/')) continue;
    const url = URL.createObjectURL(file);
    const media = file.type.startsWith('video/') ? document.createElement('video') : document.createElement('img');
    media.src = url;
    if (media.tagName === 'VIDEO') { media.controls = true; media.muted = true; }
    media.alt = 'Profile media preview';
    preview.append(media);
  }
});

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
document.querySelectorAll('[data-profile-activity]').forEach(tab => tab.addEventListener('click', async () => {
  document.querySelectorAll('[data-profile-activity]').forEach(item => item.classList.toggle('active', item === tab));
  if (activePublicProfile) await loadProfileActivity(activePublicProfile.id, tab.dataset.profileActivity);
}));
$('publicFollowButton').addEventListener('click', async () => { if (activePublicProfile) { await toggleFollow(activePublicProfile.id); await openPublicProfile(activePublicProfile.id); } });
$('publicCloseFriendButton').addEventListener('click', async () => { if (activePublicProfile) { await toggleCloseFriend(activePublicProfile.id); await openPublicProfile(activePublicProfile.id); } });
document.querySelectorAll('.network-tab').forEach(tab => tab.addEventListener('click', async () => {
  activeNetwork = tab.dataset.network;
  document.querySelectorAll('.network-tab').forEach(item => item.classList.toggle('active', item === tab));
  await loadNetwork(activeNetwork);
}));
document.querySelectorAll('.tab').forEach(tab => tab.addEventListener('click', async () => {
  currentFeed = tab.dataset.feed;
  document.querySelectorAll('.tab').forEach(item => {
    const active = item === tab;
    item.classList.toggle('active', active);
    item.setAttribute('aria-selected', String(active));
  });
  await loadFeed();
}));
supabase.auth.onAuthStateChange((event, session) => {
  if (event === 'PASSWORD_RECOVERY' && !$('passwordRecoveryDialog').open) $('passwordRecoveryDialog').showModal();
  window.setTimeout(() => { void refreshSession(session).catch(showError); }, 0);
});
applyTheme((()=>{try{return localStorage.getItem('langblue-theme')||'light';}catch{return 'light';}})());
(async () => {
  const { data, error } = await supabase.auth.getSession();
  if (error) showError(error);
  else await refreshSession(data.session);
  setComposerAccess();
})();
