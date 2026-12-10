import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const page = read('../social.html');
const script = read('../assets/js/social-platform.js');
const policy = read('../docs/COMMUNITY_POLICY.md');
const reset = read('../docs/RESET_AND_CUTOVER_PLAN.md');

test('social preview provides English and Persian posting choices', () => {
  assert.match(page, /<html lang="en" dir="ltr">/);
  assert.match(page, /<option value="en">English<\/option>/);
  assert.match(page, /<option value="fa">فارسی<\/option>/);
});

test('policy acceptance is visible before preview access', () => {
  assert.match(page, /id="rulesDialog"/);
  assert.match(page, /id="agreeRules" required/);
  assert.match(script, /lb-preview-rules-accepted/);
});

test('reports do not trigger automatic token deductions', () => {
  assert.match(policy, /A report, report count, or coordinated reporting campaign does not by itself remove content or deduct tokens/);
  assert.match(script, /No token was deducted/);
  assert.doesNotMatch(script, /deductTokens\s*\(/);
});

test('reset plan requires a verified backup before destructive operations', () => {
  assert.match(reset, /Do not delete Auth users/);
  assert.match(reset, /restore rehearsal succeeds/);
  assert.match(reset, /explicitly confirms the final destructive execution step/);
});

test('preview clearly discloses that backend actions are not connected', () => {
  assert.match(page, /front-end preview/);
  assert.match(script, /has not been published to a server/);
});
