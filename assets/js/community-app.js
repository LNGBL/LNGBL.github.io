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
  if ($('editProfileButton')) $('editProfileButton').disabled = !enabled;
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
    .select('id,public_id,username,display_name,bio,interests,spotify_track_url')
    .eq('id', user.id)
    .maybeSingle();
  if (error) throw error;
  if (existing) {
    currentProfile = existing;
    setComposerAccess();
    return true;
  }
  const metadata = user.user_metadata || {};
  const username = String(metadata.username || '').toLowerCase();
  const displayName = String(metadata.display_name || '').trim();
  if (/^[a-z0-9_]{3,24}$/.test(username) && displayName.length > 0) {
    const { data, error: insertError } = await supabase.from('community_profiles').insert({
      id: user.id, username, display_name: displayName, bio: '', interests: [], spotify_track_url: null
    }).select('id,public_id,username,display_name,bio,interests,spotify_track_url').single();
    if (!insertError) {
      currentProfile = data;
      setComposerAccess();
      return true;
    }
    if (!String(insertError.message).toLowerCase().includes('duplicate')) throw insertError;
  }
  $('profileUsername').value = username;
  $('profileDisplayName').value = displayName;
  profileDialog.showModal();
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
  await loadModerationQueue();
}
async function loadFeed() {
  let query = supabase.from('community_posts')
    .select('id,author_id,body,language,status,created_at')
    .in('status', ['published', 'pending'])
    .order('created_at', { ascending: false })
    .limit(40);
  if (currentFeed === 'mine' && currentUser) query = query.eq('author_id', currentUser.id);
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
  postList.replaceChildren();
  if (!posts?.length) {
    const empty = document.createElement('p');
    empty.className = 'empty-state';
    empty.textContent = currentFeed === 'mine' ? 'You have not published or submitted any posts yet.' : 'No approved posts yet. New posts appear after moderator review.';
    postList.append(empty);
    return;
  }
  for (const post of posts) {
    const profile = profileMap.get(post.author_id);
    const own = currentUser?.id === post.author_id;
    const article = document.createElement('article');
    article.className = 'post card';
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
    if (post.status === 'published' && currentUser && !own) {
      const actions = document.createElement('div');
      actions.className = 'post-actions';
      const follow = document.createElement('button');
      follow.type = 'button'; follow.className = 'action-button';
      follow.dataset.action = 'follow'; follow.dataset.userId = post.author_id;
      follow.textContent = currentFollowIds.has(post.author_id) ? '✓ Following' : '+ Follow';
      const report = document.createElement('button');
      report.type = 'button';
      report.className = 'action-button';
      report.dataset.action = 'report';
      report.dataset.postId = post.id;
      report.textContent = '⚑ Report';
      const block = document.createElement('button');
      block.type = 'button';
      block.className = 'action-button';
      block.dataset.action = 'block';
      block.dataset.userId = post.author_id;
      block.textContent = '⊘ Block author';
      actions.append(follow, report, block);
      article.append(actions);
    }
    postList.append(article);
  }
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
  await loadFeed(); await loadNetwork(activeNetwork);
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
  if (!currentUser || !currentProfile) return;
  $('profileUsername').value = currentProfile.username || '';
  $('profileDisplayName').value = currentProfile.display_name || '';
  $('profileBio').value = currentProfile.bio || '';
  $('profileInterests').value = (currentProfile.interests || []).join(', ');
  $('profileSpotify').value = currentProfile.spotify_track_url || '';
  $('profileDialog').showModal();
}
async function openPublicProfile(userId) {
  const { data: profile, error } = await supabase.from('community_profiles')
    .select('id,public_id,username,display_name,bio,interests,spotify_track_url').eq('id', userId).maybeSingle();
  if (error) { showError(error); return; }
  if (!profile) { notify('This profile is not available.'); return; }
  activePublicProfile = profile;
  $('publicProfileAvatar').textContent = (profile.display_name || 'L').slice(0,1).toUpperCase();
  $('publicProfileName').textContent = profile.display_name;
  $('publicProfileHandle').textContent = '@' + profile.username + ' · ' + profile.public_id;
  $('publicProfileBio').textContent = profile.bio || 'No biography added yet.';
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
    else if (type === 'following') { const unfollow = document.createElement('button'); unfollow.type = 'button'; unfollow.className = 'action-button'; unfollow.textContent = 'Unfollow'; unfollow.addEventListener('click', async () => { await toggleFollow(profile.id); }); row.append(unfollow); }
    container.append(row);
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
        options: { data: { username, display_name: displayName } }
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
  const payload = { username, display_name: displayName, bio: $('profileBio').value.trim(), interests, spotify_track_url: spotify };
  const saveQuery = currentProfile
    ? supabase.from('community_profiles').update(payload).eq('id', currentUser.id)
    : supabase.from('community_profiles').insert({ id: currentUser.id, ...payload });
  const { data, error } = await saveQuery.select('id,public_id,username,display_name,bio,interests,spotify_track_url').single();
  if (error) { showError(error); return; }
  currentProfile = data;
  profileDialog.close();
  setComposerAccess();
  await loadFeed();
});
$('composer').addEventListener('submit', async (event) => {
  event.preventDefault();
  if (!currentUser || !currentProfile) { openAuth('signup'); return; }
  const body = postText.value.trim();
  if (!body) return;
  $('composerSubmit').disabled = true;
  const { error } = await supabase.from('community_posts').insert({
    author_id: currentUser.id,
    body,
    language: $('postLanguage').value
  });
  $('composerSubmit').disabled = false;
  if (error) { showError(error); return; }
  postText.value = '';
  $('counter').textContent = '0 / 1200';
  notify('Submitted. Your post will appear publicly after moderator approval.');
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
postList.addEventListener('click', async (event) => {
  const button = event.target.closest('[data-action]');
  if (!button) return;
  if (button.dataset.action === 'view-profile') { await openPublicProfile(button.dataset.userId); return; }
  if (button.dataset.action === 'follow') { await toggleFollow(button.dataset.userId); return; }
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
$('editProfileButton').addEventListener('click', () => openProfileEditor());
$('accountButton').addEventListener('click', () => { if (!currentUser) openAuth('signup'); else openProfileEditor(); });
$('signOutButton').addEventListener('click', async () => {
  const { error } = await supabase.auth.signOut();
  if (error) showError(error); else { profileDialog.close(); notify('You have signed out.'); await refreshSession(null); }
});
$('closeProfileView').addEventListener('click', () => $('publicProfileDialog').close());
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
(async () => {
  const { data, error } = await supabase.auth.getSession();
  if (error) showError(error);
  else await refreshSession(data.session);
  setComposerAccess();
})();
