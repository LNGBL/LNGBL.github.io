import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const frontend = readFileSync(new URL('../site/assets/js/community-app.js', import.meta.url), 'utf8');

test('core community posts render before optional feed enrichment', () => {
  const paint = frontend.indexOf('Paint the essential post content immediately');
  const metadata = frontend.indexOf('const [quotedResult, profileResult, mediaResult');
  const finalPaint = frontend.indexOf('postList.replaceChildren();', metadata);
  assert.ok(paint >= 0 && metadata > paint);
  assert.ok(finalPaint > metadata);
  assert.match(frontend, /postList\.setAttribute\('aria-busy', 'false'\)/);
});

test('feed enrichment runs independent reads in parallel and tolerates optional failures', () => {
  assert.match(frontend, /const feedResults = await Promise\.allSettled\(/);
  assert.match(frontend, /result\.status === 'fulfilled' \? result\.value : \{data:\[\],error:result\.reason\}/);
  assert.match(frontend, /Optional feed data unavailable/);
  assert.match(frontend, /Community media signing request failed/);
  assert.match(frontend, /if \(loadSequence !== feedLoadSequence\) return;/);
});

test('view tracking does not block feed rendering and uses bounded batches', () => {
  assert.match(frontend, /Track views after the feed is visible/);
  assert.match(frontend, /i \+= 5/);
  assert.doesNotMatch(frontend, /await Promise\.all\(postIds\.map\(id => supabase\.rpc\('community_record_post_view'/);
});

test('session hydration starts the primary feed before secondary dashboard panels', () => {
  const session = frontend.slice(frontend.indexOf('async function refreshSession(session)'), frontend.indexOf('async function loadFeed()'));
  assert.ok(session.indexOf('const feedTask = loadFeed()') < session.indexOf('Promise.allSettled(['));
  assert.match(session, /sessionSequence !== sessionLoadSequence/);
});
