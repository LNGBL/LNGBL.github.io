import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';

const html=readFileSync(new URL('../site/messages.html',import.meta.url),'utf8');
const js=readFileSync(new URL('../site/assets/js/messages.js',import.meta.url),'utf8');
const css=readFileSync(new URL('../site/assets/css/messages.css',import.meta.url),'utf8');
const sql=readFileSync(new URL('../supabase/migrations/20261226090000_independent_direct_messaging.sql',import.meta.url),'utf8');
const home=readFileSync(new URL('../site/index.html',import.meta.url),'utf8');

test('messaging is a separate first-party LangBlue workspace',()=>{
  assert.match(home,/href="\\/messages\\.html"/);
  assert.match(html,/assets\\/js\\/messages\\.js/);
  assert.match(html,/assets\\/css\\/messages\\.css/);
  assert.match(js,/createClient\\(SUPABASE_URL/);
  assert.doesNotMatch(js,/api\\.telegram|api\\.slack|api\\.line|openai\\.com/);
});

test('messaging interface supports English, Persian and Uzbek',()=>{
  assert.match(js,/fa:/);
  assert.match(js,/uz:/);
  assert.match(js,/en:/);
  assert.match(js,/document\\.documentElement\\.dir/);
  assert.match(html,/data-i18n="title"/);
});

test('first-contact requests require recipient acceptance',()=>{
  assert.match(sql,/status text not null default 'pending'/);
  assert.match(sql,/requested_by/);
  assert.match(sql,/recipient responds to a pending direct request/);
  assert.match(sql,/status='pending'/);
  assert.match(sql,/Only one short introductory message is allowed/);
  assert.match(js,/acceptRequest/);
  assert.match(js,/declineRequest/);
});

test('blocking, reporting and server-side rate limits are enforced',()=>{
  assert.match(sql,/community_blocks/);
  assert.match(sql,/community_direct_message_reports/);
  assert.match(sql,/request_count>=8/);
  assert.match(sql,/recent_count>=30/);
  assert.match(js,/blockMember/);
  assert.match(js,/reportMessage/);
});

test('message content is rendered as text rather than HTML',()=>{
  assert.match(js,/node\\.textContent=text/);
  assert.match(js,/element\\('div','message-bubble',message\\.body\\)/);
  assert.doesNotMatch(js,/innerHTML\\s*=\\s*message\\.body/);
  assert.match(css,/\\.message-bubble/);
  assert.ok(existsSync(new URL('../site/assets/js/messages.js',import.meta.url)));
});
