import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const migration = readFileSync(new URL('../supabase/migrations/20261231190000_langblue_economic_engine.sql', import.meta.url), 'utf8');
const py = readFileSync(new URL('../economy/langblue_economy.py', import.meta.url), 'utf8');

test('economic schema is isolated and defaults to disabled', () => {
  assert.match(migration, /economy_pricing_rules/);
  assert.match(migration, /enabled boolean not null default false/);
  assert.match(migration, /economy_product_prices/);
  assert.match(migration, /market_id text not null check \(market_id in \('A','B'\)\)/);
});

test('Plan X remains Market B only, has exactly two configured cycles by default, and requires a cost floor', () => {
  assert.match(migration, /market_id text not null default 'B' check \(market_id = 'B'\)/);
  assert.match(migration, /array\[1500000,2500000\]/);
  assert.match(py, /cost_floor_not_configured/);
  assert.match(py, /threshold_not_configured/);
});

test('LN reward issuance is disabled and ledger idempotency is enforced', () => {
  assert.match(migration, /enabled boolean not null default false/);
  assert.match(migration, /idempotency_key text not null unique/);
  assert.match(migration, /not a cryptocurrency, investment/);
});

test('market choice is explicit and locked after first confirmed payment', () => {
  assert.match(migration, /economy_market_memberships/);
  assert.match(migration, /MARKET_LOCKED_AFTER_FIRST_SUCCESSFUL_PURCHASE/);
});
