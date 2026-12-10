import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const page = read('../social.html');
const homepage = read('../index.html');
const app = read('../assets/js/community-app.js');
const coreMigration = read('../supabase/migrations/20261210230000_langblue_community_mvp_core.sql');
const reportMigration = read('../supabase/migrations/20261210231500_community_reports_require_policy_acceptance.sql');
const blockMigration = read('../supabase/migrations/20261211001000_community_blocked_authors_hidden_from_feed.sql');
const grantsMigration = read('../supabase/migrations/20261210234500_community_mvp_least_privilege_grants.sql');
const socialGraphMigration = read('../supabase/migrations/20261211003000_community_profiles_follows_close_friends.sql');
const policy = read('../docs/COMMUNITY_POLICY.md');

test('community supports English and Persian posts', () => {
  assert.match(page, /<option value="en">English<\/option>/);
  assert.match(page, /<option value="fa">فارسی<\/option>/);
  assert.match(coreMigration, /language in \('en', 'fa'\)/);
});

test('account flow uses Supabase Auth and does not embed a secret key', () => {
  assert.match(app, /createClient\(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY/);
  assert.match(app, /supabase\.auth\.signUp/);
  assert.match(app, /supabase\.auth\.signInWithPassword/);
  assert.doesNotMatch(app, /service_role|sb_secret_/i);
});

test('community agreement is persisted per authenticated account', () => {
  assert.match(app, /community_policy_acceptances/);
  assert.match(app, /POLICY_VERSION = '2026-12-10'/);
  assert.match(coreMigration, /users accept current policy/);
});

test('new posts are private pending review and rate limited', () => {
  assert.match(coreMigration, /status text not null default 'pending'/);
  assert.match(coreMigration, /status = 'pending'/);
  assert.match(coreMigration, /community_enforce_post_rate_limit/);
  assert.match(coreMigration, /recent_count >= 3/);
  assert.match(coreMigration, /daily_count >= 15/);
  assert.match(app, /Submitted\. Your post will appear publicly after moderator approval/);
});

test('public access is protected by RLS and moderator claims use app_metadata', () => {
  for (const table of ['community_policy_acceptances','community_profiles','community_posts','community_reports','community_blocks']) {
    assert.match(coreMigration, new RegExp('alter table public\\.' + table + ' enable row level security'));
  }
  assert.match(coreMigration, /auth\.jwt\(\)->'app_metadata'->>'role'/);
  assert.doesNotMatch(coreMigration, /raw_user_meta_data|user_metadata/);
});

test('reports require acceptance and never automatically punish users', () => {
  assert.match(reportMigration, /community_policy_acceptances/);
  assert.match(app, /Reports do not automatically punish anyone/);
  assert.doesNotMatch(app, /deductTokens|token_ledger|delete.*author/i);
  assert.match(policy, /A report, report count, or coordinated reporting campaign does not by itself remove content or deduct tokens/);
});

test('direct messages and voice rooms are explicitly deferred from this MVP', () => {
  assert.match(page, /no direct messages or voice rooms/i);
  assert.doesNotMatch(page, /id="messages"|id="rooms"/);
});

test('community app JavaScript parses under the project Node runtime', () => {
  const result = spawnSync(process.execPath, ['--check', new URL('../assets/js/community-app.js', import.meta.url).pathname], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr || result.stdout);
});

test('account, policy, report and moderation dialogs are wired in the page', () => {
  for (const id of ['accountButton','authDialog','authForm','rulesDialog','rulesForm','profileDialog','profileForm','reportDialog','reportForm','moderationPanel','moderationQueue']) {
    assert.match(page, new RegExp('id="' + id + '"'));
  }
  assert.match(page, /type="module" src="assets\/js\/community-app\.js"/);
});

test('browser code never trusts user-editable metadata for moderator access', () => {
  assert.match(app, /rpc\('is_community_moderator'\)/);
  assert.doesNotMatch(app, /user_metadata\?\.role/);
});

test('blocking is enforced by database row-level policy and surfaced in the feed', () => {
  assert.match(coreMigration, /community_blocks/);
  assert.match(blockMigration, /not exists \([\s\S]*community_blocks/);
  assert.match(grantsMigration, /revoke all on table public\.community_posts from anon, authenticated, public/);
  assert.match(app, /community_blocks'\)\.insert/);
  assert.match(app, /Their posts will no longer appear in your feed/);
  assert.match(reportMigration, /community_policy_acceptances/);
});

test('profiles support safe public details and Spotify track links', () => {
  assert.match(socialGraphMigration, /interests text\[\]/);
  assert.match(socialGraphMigration, /spotify_track_url/);
  assert.match(socialGraphMigration, /open.*spotify.*track/);
  assert.match(app, /profileBio/);
  assert.match(app, /profileInterests/);
  assert.match(app, /profileSpotify/);
});
test('follow graph and Close Friends have distinct row-level privacy', () => {
  assert.match(socialGraphMigration, /community_follows/);
  assert.match(socialGraphMigration, /community_close_friends/);
  assert.match(socialGraphMigration, /close friends list is private to its owner/);
  assert.match(app, /toggleFollow/);
  assert.match(app, /toggleCloseFriend/);
  assert.match(page, /data-network="followers"/);
  assert.match(page, /data-network="following"/);
  assert.match(page, /data-network="close"/);
});
test('moderator authority includes the trusted server-side platform admin registry', () => {
  assert.match(socialGraphMigration, /public\.platform_admins/);
  assert.match(socialGraphMigration, /auth\.jwt\(\)->'app_metadata'->>'role'/);
  assert.match(socialGraphMigration, /security definer/);
  assert.doesNotMatch(socialGraphMigration, /raw_user_meta_data|user_metadata/);
});

test('root homepage opens the new community platform', () => {
  assert.match(homepage, /url=\/social\.html/);
  assert.match(homepage, /location\.replace\('\/social\.html'\)/);
});
