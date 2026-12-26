import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';

const html=readFileSync(new URL('../site/index.html',import.meta.url),'utf8');
const js=readFileSync(new URL('../site/assets/js/community-app.js',import.meta.url),'utf8');
const sw=readFileSync(new URL('../site/sw.js',import.meta.url),'utf8');
const css=readFileSync(new URL('../site/assets/css/community.css',import.meta.url),'utf8');

test('conversation tools are integrated into the existing home room',()=>{
  assert.ok(html.includes('id="feed"'));
  assert.ok(!html.includes('id="roomSearchForm"'));
  assert.ok(!html.includes('Search conversations'));
  assert.ok(html.includes('id="commentDialog"'));
  assert.ok(html.includes('id="threadTypingStatus"'));
  assert.ok(!html.includes('href="/messages.html"'));
  assert.ok(!sw.includes("'/messages.html'"));
  assert.ok(!existsSync(new URL('../site/messages.html',import.meta.url)));
});

test('the first-party ranked room-search engine remains available without a duplicate feed control',()=>{
  assert.ok(js.includes("supabase.from('community_posts')"));
  assert.ok(js.includes("supabase.from('community_post_comments')"));
  assert.ok(js.includes('activeRoomSearch'));
  assert.ok(!js.includes('roomSearchForm'));
  assert.ok(!js.includes('roomSearchInput'));
  assert.ok(!js.includes('roomSearchStatus'));
  assert.ok(js.includes('buildRoomSearchFilter'));
  assert.ok(js.includes('scoreRoomSearchMatch'));
  assert.ok(!js.includes('roomSearchTimer'));
});

test('existing conversation threads support live updates and ephemeral typing presence',()=>{
  assert.ok(js.includes("supabase.channel('langblue-public-room:'"));
  assert.ok(js.includes("'postgres_changes'"));
  assert.ok(js.includes("'presence'"));
  assert.ok(js.includes('setThreadTyping'));
  assert.ok(js.includes('removeChannel'));
  assert.ok(css.includes('.thread-live-status'));
});

test('message insights are deterministic, local and safely rendered',()=>{
  assert.ok(js.includes('function analyzeConversationText'));
  assert.ok(js.includes('analyzed on this device'));
  assert.ok(js.includes('textContent='));
  assert.ok(!js.includes('openai.com'));
  assert.ok(!js.includes('api.telegram'));
  assert.ok(!js.includes('api.slack'));
});

test('the existing writing helper and moderation controls remain in the main app',()=>{
  assert.ok(html.includes('id="writingTools"'));
  assert.ok(html.includes('id="moderationQueue"'));
  assert.ok(js.includes('community_reports'));
});
