import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';

const migration = readFileSync(new URL('../supabase/migrations/20261219120000_subscription_order_workflow.sql', import.meta.url), 'utf8');
const edge = readFileSync(new URL('../supabase/functions/langblue-subscription-orders/index.ts', import.meta.url), 'utf8');
const worker = readFileSync(new URL('../.github/workflows/subscription-order-worker.yml', import.meta.url), 'utf8');
const config = readFileSync(new URL('../supabase/config.toml', import.meta.url), 'utf8');

test('paid plan catalogue is restricted to the five current plans', () => {
  for (const id of ['irt_21d','irt_1m','irt_3m','irt_6m','irt_12m']) {
    assert.ok(migration.includes("'" + id + "'"));
    assert.ok(edge.includes('"' + id + '"'));
  }
  assert.match(migration, /update public\.plans set active=false where id in \('irt_7d','irt_14d'\)/);
  assert.match(edge, /const PAID_PLANS = new Set\(\["irt_21d","irt_1m","irt_3m","irt_6m","irt_12m"\]\)/);
});

test('weekly order capacity is 50 plus one owner-approved random draw of at most 10', () => {
  assert.match(migration, /base_capacity integer not null default 50 check \(base_capacity=50\)/);
  assert.match(migration, /extra_capacity integer not null default 0 check \(extra_capacity in \(0,10\)\)/);
  assert.match(migration, /order by random\(\)[\s\S]*limit 10/);
  assert.match(migration, /RANDOM_SELECTION_ALREADY_DONE/);
});

test('contact windows and payment-anchored 48-hour timer are server-side', () => {
  assert.match(edge, /values\.weekday === "Thu" && minute >= 20 \* 60 && minute < 23 \* 60/);
  assert.match(edge, /values\.weekday === "Fri" && minute >= 18 \* 60 && minute < 24 \* 60/);
  assert.match(migration, /now\(\)\+interval '48 hours'/);
  assert.match(migration, /payment_confirmed_at=now\(\)/);
});

test('Iran-only checks fail closed and use trusted ingress headers, not browser fields', () => {
  assert.match(edge, /cf-ipcountry/);
  assert.match(edge, /cf-connecting-ip/);
  assert.match(edge, /HMAC/);
  assert.match(edge, /LANGBLUE_IP_HASH_KEY/);
  assert.match(edge, /country !== "IR"/);
  assert.match(migration, /subscription_ip_denylist/);
});

test('activation code inventory is encrypted and reservation is bound to the redeemer', () => {
  assert.match(edge, /AES-GCM/);
  assert.match(migration, /subscription_code_vault/);
  assert.match(edge, /admin_vault_existing/);
  assert.match(edge, /update\(\{ code: null \}\)/);
  assert.match(migration, /order_reserved/);
  assert.match(migration, /CODE_NOT_ASSIGNED_TO_USER/);
  assert.match(migration, /coalesce\(v_plan\.months,0\)>0[\s\S]*make_interval\(months=>v_plan\.months\)/);
});

test('scheduled worker uses a dedicated secret and five-minute cadence', () => {
  assert.match(worker, /cron: "\*\/5 \* \* \* \*"/);
  assert.match(worker, /LANGBLUE_SUBSCRIPTION_WORKER_SECRET/);
  assert.match(config, /\[functions\.langblue-subscription-orders\][\s\S]*verify_jwt = false/);
  assert.ok(existsSync(new URL('../docs/SUBSCRIPTION_ORDER_WORKFLOW.md', import.meta.url)));
});
