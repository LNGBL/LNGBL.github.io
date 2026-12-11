import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
const html=readFileSync(new URL('../site/index.html',import.meta.url),'utf8');
const app=readFileSync(new URL('../site/assets/js/community-app.js',import.meta.url),'utf8');
const css=readFileSync(new URL('../site/assets/css/community.css',import.meta.url),'utf8');
test('community app is the root page and has canonical SEO metadata',()=>{
 assert.match(html,/<link rel="canonical" href="https:\/\/lngbl\.github\.io\/">/);
 assert.match(html,/<title>LangBlue \|/);
 assert.match(html,/application\/ld\+json/);
 assert.doesNotMatch(html,/LangBlue Grammar|Vocabulary platform|Flashcard/i);
});
test('community controls and safety surfaces are present',()=>{
 for(const id of ['composer','postText','memberSearch','networkList','moderationQueue','authDialog','profileDialog','rulesDialog','reportDialog','passwordRecoveryDialog'])assert.ok(html.includes('id="'+id+'"'),id);
 assert.match(html,/Posts appear immediately/i);
 assert.doesNotMatch(html,/held for moderator review/i);
 assert.match(html,/political advocacy/i);
});
test('post engagement, Explore and themes are connected to the interface',()=>{
 assert.match(html,/data-feed="explore"/);
 assert.match(html,/themeSelect/);
 assert.match(app,/community_post_engagement/);
 assert.match(app,/community_post_likes/);
 assert.match(app,/community_post_explore_suggestions/);
 assert.match(app,/navigator\.share/);
 assert.match(app,/loadPeopleSuggestions/);
 assert.match(app,/community_post_views/);
 assert.match(app,/community_post_bookmarks/);
 assert.match(app,/community_post_reposts/);
 assert.match(html,/data-feed="saved"/);

});
test('password recovery uses Supabase Auth and does not issue temporary passwords',()=>{
 assert.match(app,/resetPasswordForEmail/);
 assert.match(app,/updateUser\(\{ password \}\)/);
 assert.match(app,/PASSWORD_RECOVERY/);
 assert.doesNotMatch(app,/temporary password|send.*password/i);
});
test('responsive assets and writing helpers exist',()=>{
 assert.ok(existsSync(new URL('../site/assets/js/writing-tools.js',import.meta.url)));
 assert.match(css,/@media\(max-width:680px\)/);
 assert.match(css,/prefers-reduced-motion/);
});

test('community expansion migration adds private saves and aggregate engagement',()=>{
 const migration=readFileSync(new URL('../supabase/migrations/20261211120000_community_views_bookmarks_reposts_comments.sql',import.meta.url),'utf8');
 for(const table of ['community_post_views','community_post_bookmarks','community_post_reposts','community_comments']) assert.match(migration,new RegExp('create table if not exists public\\.'+table));
 assert.match(migration,/enable row level security/i);
 assert.match(migration,/security definer/i);
 assert.match(migration,/cardinality\(coalesce\(p_post_ids/);
});

test('composer visual tools and learning profile fields are present',()=>{
 for(const id of ['pollToggle','pollPanel','linkToggle','linkPanel','contentWarning','contentNote','languageRole','languageLevel','profileMedia','profileMediaPreview']) assert.ok(html.includes('id="'+id+'"'),id);
 assert.match(app,/toggleComposerPanel/);
 assert.match(app,/Choose up to 3 profile media items/);
 assert.match(css,/\.composer-tool-panel/);
 assert.match(css,/\.profile-media-preview/);
});
test('public profile has Post, Repost and Comment activity tabs',()=>{
 for(const type of ['posts','reposts','comments']) assert.ok(html.includes('data-profile-activity="'+type+'"'),type);
 assert.match(app,/loadProfileActivity/);
 assert.match(app,/community_post_reposts/);
 assert.match(css,/\.profile-activity-tabs/);
});
test('community application JavaScript parses successfully',()=>{
 execFileSync(process.execPath,['--check',new URL('../site/assets/js/community-app.js',import.meta.url).pathname],{stdio:'pipe'});
});

test('three-second quick reaction picker is available without copied character artwork',()=>{
 assert.match(app,/}, 3000\)/);
 assert.match(app,/Quick reactions/);
 for(const symbol of ['✨','🌿','💡','👏','☕','📚']) assert.ok(app.includes(symbol),symbol);
 assert.match(css,/\.sticker-picker/);
});

test('official project and blue-star identity is visible',()=>{
 assert.match(html,/Official LangBlue project/);
 assert.match(html,/Power 👨/);
 assert.match(html,/100,000 followers/);
 assert.match(css,/\.gold-star/);
 assert.match(css,/\.blue-star/);
});

test('composer polls, HTTPS links, content notes and vote storage are wired',()=>{
 const migration=readFileSync(new URL('../supabase/migrations/20261211130000_langblue_composer_learning_media.sql',import.meta.url),'utf8');
 for(const field of ['link_url','content_note','poll_question','poll_options','language_role','language_level','media_paths']) assert.match(migration,new RegExp('add column if not exists '+field));
 assert.match(migration,/community_poll_votes/);
 assert.match(migration,/community_poll_results/);
 assert.match(app,/community_poll_results/);
 assert.match(app,/community_poll_votes/);
 assert.match(app,/poll_question:/);
 assert.match(app,/link_url:/);
 assert.match(app,/content_note:/);
});
test('profile media uses bounded uploads and owner-scoped storage policies',()=>{
 const migration=readFileSync(new URL('../supabase/migrations/20261211130000_langblue_composer_learning_media.sql',import.meta.url),'utf8');
 assert.match(migration,/cardinality\(media_paths\) <= 3/);
 assert.match(migration,/file_size_limit/);
 assert.match(migration,/storage\.foldername\(name\)/);
 assert.match(app,/langblue-profile-media/);
 assert.match(app,/15 \* 1024 \* 1024/);
 assert.match(html,/id="publicProfileMedia"/);
});
test('wellbeing prompts are non-blocking and level-based discovery is connected',()=>{
 assert.match(app,/checkWellbeingPrompts/);
 assert.match(app,/5\*60\*60\*1000/);
 assert.match(app,/language_level/);
 assert.match(html,/id="wellbeingCard"/);
 assert.match(css,/eye-comfort/);
});
