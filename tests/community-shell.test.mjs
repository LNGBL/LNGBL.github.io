import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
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
 assert.match(html,/without prior review/i);
 assert.match(html,/Political activity is not permitted/i);
 assert.match(html,/independent scientific and research community/i);
});
test('post engagement, Explore and themes are connected to the interface',()=>{
 assert.match(html,/data-feed="explore"/);
 assert.match(html,/themeSelect/);
 assert.match(app,/community_post_engagement/);
 assert.match(app,/community_post_likes/);
 assert.match(app,/community_post_explore_suggestions/);
 assert.match(app,/navigator\.share/);
 assert.match(app,/loadPeopleSuggestions/);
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

test('social discovery is age-banded and dating is adult-only with mutual opt-in',()=>{
 assert.match(app,/community_my_discovery_access/);
 assert.match(app,/community_friend_discovery_candidates/);
 assert.match(app,/community_dating_set_enabled/);
 assert.match(app,/community_dating_like/);
 assert.match(app,/community_dating_matches/);
 assert.match(html,/<details class="private-connection-settings dating-panel" id="datingPanel" hidden>/);
 assert.match(html,/summary>Connection preferences<\/summary>/);
 assert.match(html,/id="datingOptIn"/);
 assert.doesNotMatch(html,/ADULT-ONLY\s*[·|\-]?\s*18\+/);
 assert.doesNotMatch(html,/id="datingPanel"[^>]*side-card/);
 assert.match(app,/panel\.hidden = true;[\s\S]*if \(!currentUser \|\| !discoveryAccess\.can_date\) return;[\s\S]*panel\.hidden = false;/);
 assert.match(html,/id="profileFriendSuggestions"/);
 assert.match(html,/id="publicBlockButton"/);
 assert.match(app,/blockCommunityMember/);
});
test('age-safe social discovery does not expose self-declared age controls',()=>{
 assert.doesNotMatch(html,/id="profileBirthYear"|id="profileAge"/);
 assert.match(app,/discoveryAccess\.can_date/);
 assert.match(app,/discoveryAccess\.can_discover_friends/);
});
