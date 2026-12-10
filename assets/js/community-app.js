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
  $('accountButton').textContent = currentUser ? (currentProfile?.username ? '@' + currentProfile.username : 'Account') : 'Sign in';
}
function setAuthMode(mode) {
  authMode = mode;
  const signup = mode === 'signup';
  $('signupFields').hidden = !signup;
  $('authUsername').disabled = !signup;
  $('authPassword').setAttribute('autocomplete', signup ? 'new-password' : 'current-password');
  $('authDisplayName').disabled = !signup;
  $('authSubmit').textContent = signup ? 'Create account' : 'Sign in';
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
    .select('id,public_id,username,display_name,bio')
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
      id: user.id, username, display_name: displayName, bio: ''
    }).select('id,public_id,username,display_name,bio').single();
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
    currentFeed = 'latest';
    document.querySelectorAll('.tab').forEach(tab => { const active = tab.dataset.feed === 'latest'; tab.classList.toggle('active', active); tab.setAttribute('aria-selected', String(active)); });
    setComposerAccess();
    await loadFeed();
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
  await loadFeed();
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
      .select('id,username,display_name,public_id')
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
    const body = document.createElement('p');
    body.className = 'post-copy';
    body.textContent = post.body;
    if (post.language === 'fa') body.dir = 'rtl';
    article.append(head, body);
    if (post.status === 'published' && currentUser && !own) {
      const actions = document.createElement('div');
      actions.className = 'post-actions';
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
      actions.append(report, block);
      article.append(actions);
    }
    postList.append(article);
  }
}
async function loadModerationQueue() {
  const role = currentUser?.app_metadata?.role;
  const panel = $('moderationPanel');
  if (!['admin', 'moderator'].includes(role)) { panel.hidden = true; return; }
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
$('accountButton').addEventListener('click', async () => {
  if (!currentUser) { openAuth('signup'); return; }
  const { error } = await supabase.auth.signOut();
  if (error) showError(error);
  else { notify('You have signed out.'); await refreshSession(null); }
});
$('signupMode').addEventListener('click', () => setAuthMode('signup'));
$('loginMode').addEventListener('click', () => setAuthMode('login'));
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
  const { data, error } = await supabase.from('community_profiles').insert({
    id: currentUser.id, username, display_name: displayName, bio: ''
  }).select('id,public_id,username,display_name,bio').single();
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
document.querySelectorAll('.tab').forEach(tab => tab.addEventListener('click', async () => {
  currentFeed = tab.dataset.feed;
  document.querySelectorAll('.tab').forEach(item => {
    const active = item === tab;
    item.classList.toggle('active', active);
    item.setAttribute('aria-selected', String(active));
  });
  await loadFeed();
}));
supabase.auth.onAuthStateChange((_event, session) => {
  window.setTimeout(() => { void refreshSession(session).catch(showError); }, 0);
});
(async () => {
  const { data, error } = await supabase.auth.getSession();
  if (error) showError(error);
  else await refreshSession(data.session);
  setComposerAccess();
})();
