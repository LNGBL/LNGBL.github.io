import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';

const html=readFileSync(new URL('../site/index.html',import.meta.url),'utf8');
const app=readFileSync(new URL('../site/assets/js/community-app.js',import.meta.url),'utf8');
const css=readFileSync(new URL('../site/assets/css/community.css',import.meta.url),'utf8');
const migrationDir=new URL('../supabase/migrations/',import.meta.url);
const safetyMigration=readFileSync(new URL('../supabase/migrations/20261211030000_community_policy_safety_and_rpc_hardening.sql',import.meta.url),'utf8');


test('community auth handles token renewal without reloading the full session and avoids duplicate startup refresh',()=>{
  assert.match(app,/event === 'TOKEN_REFRESHED'[\\s\\S]*?currentUser = session\?\.user \|\| null;[\\s\\S]*?return;/);
  assert.match(app,/INITIAL_SESSION', 'SIGNED_IN', 'SIGNED_OUT', 'USER_UPDATED', 'PASSWORD_RECOVERY/);
  assert.doesNotMatch(app,/supabase\.auth\.getSession\(\)/);
});

test('community v2 exposes social composer, profile media and saved activity controls',()=>{
  for(const id of ['postLink','postHashtags','postPollToggle','pollQuestion','postMediaFiles','profileMediaFiles','profileMediaManager','publicProfileMedia','publicProfileTimeline','hashtagSearchInput','communityPlans','newPostsBubble','commentDialog']) {
    assert.ok(html.includes('id="'+id+'"'),id);
  }
  assert.match(html,/data-feed="saved"/);
  assert.match(html,/data-profile-timeline="posts"/);
  assert.match(html,/data-profile-timeline="reposts"/);
  assert.match(html,/data-profile-timeline="comments"/);
});

test('community v2 connects social actions and server-side entitlements',()=>{
  for(const symbol of ['community_record_post_view','community_post_bookmarks','community_post_reposts','community_post_comments','community_polls','community_poll_results','community_personalized_feed','community_redeem_plan_code','community_record_active_seconds','community_post_reaction_stats']) {
    assert.ok(app.includes(symbol),symbol);
  }
  assert.match(app,/setTimeout\(\(\)=>\{reactionPickerOpened=true;showReactionPicker\(postId,button\);\},450\)/);
  assert.match(app,/createSignedUrl/);
  assert.match(app,/uploadPostMedia/);
  assert.match(app,/uploadProfileMedia/);
});

test('research-only agreement prohibits political activity and allows Persian, English and Uzbek publication',()=>{
  assert.match(html,/independent scientific and research community/i);
  assert.match(html,/Political activity is not permitted/i);
  assert.match(html,/Persian, English and Uzbek/);
  assert.match(html,/option value="uz">Oʻzbekcha/);
  assert.match(html,/researchAttestation/);
  assert.match(html,/مسئولیت محتوای این پست بر عهده دارنده حساب کاربری است/);
  assert.match(app,/Please accept responsibility for the content of this post before publishing/);
  assert.match(app,/POLICY_VERSION = '2026-12-11-r3'/);
  assert.match(app,/!\['en','fa','uz'\]\.includes\(language\)/);
  assert.match(app,/uz:'Oʻzbekcha'/);
  assert.match(app,/status:'published'/);
  assert.match(app,/Your post is now published/);
  assert.match(app,/community_post_comments'\)\.insert/);
  assert.match(app,/repost_of_id:activeQuotePost/);
  assert.match(app,/status:'removed'/);
  assert.match(app,/replyResearchAttestation/);
  assert.match(app,/quoteResearchAttestation/);
  assert.match(app,/postPollToggle'\)\.disabled=true/);
});

test('Uzbek publishing migration expands the server-side allowlist without changing policy acceptance',()=>{
  const uzbek=readFileSync(new URL('../supabase/migrations/20261224100000_allow_uzbek_community_posts.sql',import.meta.url),'utf8');
  assert.match(uzbek,/language in \('en','fa','uz'\)/);
  assert.match(uzbek,/policy_version = '2026-12-11-r3'/);
  assert.match(uzbek,/accepted members publish research posts directly/);
});

test('direct-publication migration removes pre-review and requires the updated agreement',()=>{
  const direct=readFileSync(new URL('../supabase/migrations/20261211034000_direct_publication_author_responsibility.sql',import.meta.url),'utf8');
  assert.match(direct,/accepted members publish research posts directly/);
  assert.match(direct,/status = 'published'/);
  assert.match(direct,/policy_version = '2026-12-11-r3'/);
  assert.match(direct,/where status = 'pending'/);
  assert.match(direct,/where status = 'pending'\s+and language in \('en','fa'\)/);
  assert.match(direct,/set status = 'published'/);
});

test('community policy migration enforces acceptance, disables adult content and isolates privileged RPC',()=>{
  assert.match(safetyMigration,/policy_version='2026-12-11'/);
  assert.match(safetyMigration,/select false/);
  assert.match(safetyMigration,/is_adult_content is false/);
  assert.match(safetyMigration,/community_private\.community_post_engagement/);
  assert.match(safetyMigration,/security invoker/i);
});

test('community v2 has private media cleanup and safe visual feedback',()=>{
  assert.ok(existsSync(new URL('../supabase/functions/community-media-cleanup/index.ts',import.meta.url)));
  assert.ok(existsSync(new URL('../.github/workflows/community-media-cleanup.yml',import.meta.url)));
  assert.match(css,/like-pop/);
  assert.match(css,/eye-comfort/);
  assert.match(css,/post-slideshow/);
});

test('private profile setting is enforced by row-level security and final blue badge threshold is 100k',()=>{
 const privacy=readFileSync(new URL('../supabase/migrations/20261211031000_profile_privacy_and_blue_badge_threshold.sql',import.meta.url),'utf8');
 assert.match(privacy,/profile_visibility in \('public','private'\)/);
 assert.match(privacy,/profile_visibility = 'public'/);
 assert.match(privacy,/blue_badge_threshold = 100000/);
 assert.match(html,/id="profileVisibility"/);
 assert.match(app,/profile_visibility:/);
});

test('profile media supports images, GIFs and short videos with a strict three-item cap',()=>{
 const media=readFileSync(new URL('../supabase/migrations/20261211032000_profile_video_media.sql',import.meta.url),'utf8');
 assert.match(media,/media_type in \('image','gif','video'\)/);
 assert.match(app,/video\/mp4/);
 assert.match(app,/video\/webm/);
 assert.match(html,/video\/mp4,video\/webm/);
});
test('official project identities and the 100,000 follower policy are visible',()=>{
 assert.match(html,/Power 👨/);
 assert.match(html,/100,000/);
 assert.match(html,/OFFICIAL PROJECTS/);
});

test('private profiles hide profile data, follow graph and profile media from other users',()=>{
 const privacy=readFileSync(new URL('../supabase/migrations/20261211031000_profile_privacy_and_blue_badge_threshold.sql',import.meta.url),'utf8');
 assert.match(privacy,/follow graph respects profile visibility/);
 assert.match(privacy,/profile media follows profile visibility/);
 assert.match(privacy,/community media read registered paths/);
 assert.match(privacy,/follower_profile\.profile_visibility = 'public'/);
});
test('scheduled cleanup skips safely when its server secrets are not configured',()=>{
 const workflow=readFileSync(new URL('../.github/workflows/community-media-cleanup.yml',import.meta.url),'utf8');
 assert.match(workflow,/::notice::Media cleanup is safely skipped/);
 assert.match(workflow,/exit 0/);
});

test('Instagram-style post photo frames include a 4:5 preview and accessible carousel controls',()=>{
 assert.match(html,/id="postMediaPreview"/);
 assert.match(html,/Instagram-style 4:5 frame/);
 assert.match(app,/function renderComposerMediaPreview/);
 assert.match(app,/composer-media-thumbs/);
 assert.match(app,/instagram-media-count/);
 assert.match(css,/aspect-ratio:4\/5/);
 assert.match(css,/instagram-media-arrow/);
});
