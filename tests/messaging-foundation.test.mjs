import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';

const html=readFileSync(new URL('../site/messages.html',import.meta.url),'utf8');
const js=readFileSync(new URL('../site/assets/js/messages.js',import.meta.url),'utf8');
const css=readFileSync(new URL('../site/assets/css/messages.css',import.meta.url),'utf8');
const sql=readFileSync(new URL('../supabase/migrations/20261226090000_independent_direct_messaging.sql',import.meta.url),'utf8');
const home=readFileSync(new URL('../site/index.html',import.meta.url),'utf8');

test('messaging is a separate first-party LangBlue workspace',()=>{
  assert.ok(home.includes('href="/messages.html"'));
  assert.ok(html.includes('assets/js/messages.js'));
  assert.ok(html.includes('assets/css/messages.css'));
  assert.ok(js.includes('createClient(SUPABASE_URL'));
  assert.doesNotMatch(js,/api\\.telegram|api\\.slack|api\\.line|openai\\.com/);
});

test('messaging interface supports English, Persian and Uzbek',()=>{
  assert.ok(js.includes('en:'));
  assert.ok(js.includes('fa:'));
  assert.ok(js.includes('uz:'));
  assert.ok(js.includes('document.documentElement.dir'));
  assert.ok(html.includes('data-i18n="title"'));
});

test('first-contact requests require recipient acceptance',()=>{
  assert.ok(sql.includes("status text not null default 'pending'"));
  assert.ok(sql.includes('requested_by'));
  assert.ok(sql.includes('community_follows'));
  assert.ok(sql.includes('mutual followers'));
  assert.ok(js.includes('mutualFollowRequired'));
  assert.ok(sql.includes('recipient responds to a pending direct request'));
  assert.ok(sql.includes("status='pending'"));
  assert.ok(sql.includes('Only one short introductory message is allowed'));
  assert.ok(js.includes('acceptRequest'));
  assert.ok(js.includes('declineRequest'));
});

test('blocking, reporting and server-side rate limits are enforced',()=>{
  assert.ok(sql.includes('community_blocks'));
  assert.ok(sql.includes('community_direct_message_reports'));
  assert.ok(sql.includes('request_count>=8'));
  assert.ok(sql.includes('recent_count>=30'));
  assert.ok(js.includes('blockMember'));
  assert.ok(js.includes('reportMessage'));
});

test('message content is rendered as text rather than HTML',()=>{
  assert.ok(js.includes('node.textContent = text'));
  assert.ok(js.includes("element('div','message-bubble',message.body)"));
  assert.doesNotMatch(js,/innerHTML\\s*=\\s*message\\.body/);
  assert.ok(css.includes('.message-bubble'));
  assert.ok(existsSync(new URL('../site/assets/js/messages.js',import.meta.url)));
});
