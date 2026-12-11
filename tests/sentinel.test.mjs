import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const migration = readFileSync(new URL('../supabase/migrations/20261211170000_sentinel_background_moderation.sql', import.meta.url), 'utf8');
const worker = readFileSync(new URL('../sentinel/worker.py', import.meta.url), 'utf8');
const readme = readFileSync(new URL('../sentinel/README.md', import.meta.url), 'utf8');
const app = readFileSync(new URL('../site/assets/js/community-app.js', import.meta.url), 'utf8');

test('Sentinel queues new and edited posts/comments in a private schema', () => {
  assert.match(migration, /create schema if not exists community_private/i);
  assert.match(migration, /community_posts_enqueue_sentinel/);
  assert.match(migration, /community_comments_enqueue_sentinel/);
  assert.match(migration, /for update skip locked/i);
  assert.match(migration, /revoke all on table community_private\.sentinel_jobs/i);
});

test('Sentinel is label-only and does not automate punitive actions', () => {
  assert.match(readme, /This release is label-only/i);
  assert.match(readme, /does not block publication/i);
  assert.doesNotMatch(worker, /delete from public\.community_posts/i);
  assert.doesNotMatch(worker, /ban|suspend|lock account/i);
});

test('Sentinel category taxonomy is content-focused and excludes political viewpoint labels', () => {
  for (const category of ['religious_hate', 'gender_based_hostility', 'abusive_language']) {
    assert.ok(worker.includes(category), category);
  }
  assert.match(readme, /Political viewpoint.*is not a label category/i);
  assert.doesNotMatch(worker, /political_opposition|anti_government|government_criticism/i);
});

test('Community feed renders Sentinel labels without hiding the original post', () => {
  assert.match(app, /sentinel_status/);
  assert.match(app, /sentinel_categories/);
  assert.match(app, /Sentinel flag/);
  assert.match(app, /article\.append\(body\)/);
});
