import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';

const migration = readFileSync(new URL('../supabase/migrations/20261219120000_subscription_order_workflow.sql', import.meta.url), 'utf8');
const edge = readFileSync(new URL('../supabase/functions/langblue-subscription-orders/index.ts', import.meta.url), 'utf8');
const customer = readFileSync(new URL('../site/assets/js/subscription-orders.js', import.meta.url), 'utf8');
const worker = readFileSync(new URL('../.github/workflows/subscription-order-worker.yml', import.meta.url), 'utf8');
const membership = readFileSync(new URL('../supabase/migrations/20261219143744_community_membership_private_order_messaging.sql', import.meta.url), 'utf8');
const membershipRls = readFileSync(new URL('../supabase/migrations/20261219143820_restrict_membership_inbox_reads_to_order_owner.sql', import.meta.url), 'utf8');
const membershipUi = readFileSync(new URL('../site/assets/js/community-membership.js', import.meta.url), 'utf8');
const membershipPricing = readFileSync(new URL('../supabase/migrations/20261219180000_community_membership_independent_catalog_and_renewal_pricing.sql', import.meta.url), 'utf8');
const config = readFileSync(new URL('../supabase/config.toml', import.meta.url), 'utf8');
const membershipDelivery = readFileSync(new URL('../supabase/migrations/202612240001_membership_code_auto_delivery.sql', import.meta.url), 'utf8');
const membershipFeedbackMigration = readFileSync(new URL('../supabase/migrations/20261229160000_membership_feedback_archive.sql', import.meta.url), 'utf8');

const pricingMigration = readFileSync(new URL('../supabase/migrations/20261229180000_daily_plan_renewal_pricing.sql', import.meta.url), 'utf8');

test('paid catalogue includes all daily, monthly and annual plans', () => {
  for (const id of ['irt_7d','irt_14d','irt_21d','irt_28d5h','irt_1m','irt_3m','irt_4m','irt_6m','irt_12m','irt_1y','irt_2y','irt_3y']) {
    assert.ok(pricingMigration.includes("'" + id + "'"));
    assert.ok(edge.includes('"' + id + '"'));
  }
  assert.match(pricingMigration, /subscription_requests_plan_valid/);
  assert.match(edge, /duration_hours,category,price_irt/);
});

test('daily renewal pricing is anchored to the first successful payment for that exact plan', () => {
  assert.match(pricingMigration, /min\(r\.payment_confirmed_at\)/);
  assert.match(pricingMigration, /interval '6 months'/);
  assert.match(pricingMigration, /v_multiplier := 1\.5/);
  assert.match(pricingMigration, /v_multiplier := 4\.5/);
  assert.match(edge, /subscription_order_set_quote/);
  assert.doesNotMatch(edge, /Number\(body\.amountIrt\)/);
});

test('daily plans preserve the additional five hours through activation', () => {
  assert.match(pricingMigration, /duration_hours/);
  assert.match(pricingMigration, /v_plan\.duration_hours/);
  assert.match(customer, /قیمت پایه/);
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

test('database cron is the only scheduled purchase worker; GitHub dispatch is manual', () => {
  assert.match(worker, /workflow_dispatch:/);
  assert.doesNotMatch(worker, /schedule:/);
  assert.match(worker, /LANGBLUE_SUBSCRIPTION_WORKER_SECRET/);
  assert.match(membershipDelivery, /cron\.alter_job\([\s\S]*command\s*=>/);
  assert.match(membershipDelivery, /langblue_subscription_worker_secret/);
  assert.match(config, /\[functions\.langblue-subscription-orders\][\s\S]*verify_jwt = false/);
  assert.ok(existsSync(new URL('../docs/SUBSCRIPTION_ORDER_WORKFLOW.md', import.meta.url)));
});

test('membership delivery reserves a code atomically and never marks delivery by timer alone', () => {
  const claimStart = membershipDelivery.indexOf('create or replace function public.community_membership_claim_code');
  const markStart = membershipDelivery.indexOf('create or replace function public.community_membership_mark_code_delivered');
  const workerStart = membershipDelivery.indexOf('create or replace function public.langblue_subscription_due_worker');
  const schedulerStart = membershipDelivery.indexOf('-- Run the Edge Function every minute');
  assert.ok(claimStart >= 0 && markStart > claimStart && workerStart > markStart && schedulerStart > workerStart);
  const claim = membershipDelivery.slice(claimStart, markStart);
  const mark = membershipDelivery.slice(markStart, workerStart);
  const dbWorker = membershipDelivery.slice(workerStart, schedulerStart);
  assert.match(claim, /for update of c skip locked/i);
  assert.match(claim, /assigned_to_order/);
  assert.match(mark, /CODE_NOT_ASSIGNED_TO_ORDER/);
  assert.match(mark, /insert into public\.community_membership_messages/);
  assert.match(mark, /order_stage='delivered'/);
  assert.match(dbWorker, /conversation_closed_at=now\(\)/);
  assert.match(dbWorker, /delete from public\.community_membership_messages/);
  assert.doesNotMatch(dbWorker, /set order_stage='delivered'/);
  assert.match(edge, /community_membership_claim_code/);
  assert.match(edge, /community_membership_mark_code_delivered/);
  assert.match(edge, /decryptCode\(claimed\.data\.ciphertext, claimed\.data\.iv\)/);
});

test('Community Membership has a private order-scoped inbox with owner-only RLS', () => {
  assert.match(membership, /create table if not exists public\.community_membership_orders/);
  assert.match(membership, /create table if not exists public\.community_membership_messages/);
  assert.match(membershipRls, /requester_user_id = \(select auth\.uid\(\)\)/);
  assert.match(membership, /revoke all on public\.community_membership_messages from anon,authenticated/);
  assert.match(edge, /membership_create_order/);
  assert.match(edge, /membership_thread/);
  assert.match(edge, /membership_admin_queue/);
  assert.match(edge, /LB-C8F5670A/);
});

test('Extended Access bounds request bodies, rate-limits private messaging, and reports blocked delivery clearly', () => {
  assert.match(edge, /MAX_REQUEST_BODY_BYTES = 16 \* 1024/);
  assert.match(edge, /getReader\(\)/);
  assert.match(edge, /langblue_consume_rate_limit/);
  assert.match(edge, /membership-message-minute/);
  assert.match(edge, /membership-message-hour/);
  assert.match(edge, /membership-create-day/);
  assert.match(membershipUi, /delivery_blocked:'ارسال کد فعلاً متوقف است/);
  assert.match(membershipUi, /کد وریفای در همین گفت‌وگو ارسال شد/);
});

test('delivered membership orders require one-time owner feedback before leaving the admin queue', () => {
  const adminUi = readFileSync(new URL('../site/assets/js/admin-subscriptions.js', import.meta.url), 'utf8');
  assert.match(membershipFeedbackMigration, /feedback_rating in \('like','dislike'\)/);
  assert.match(edge, /action === "membership_feedback"/);
  assert.match(edge, /\.eq\("requester_user_id", user\.id\)/);
  assert.match(edge, /\.eq\("order_stage", "delivered"\)/);
  assert.match(edge, /\.is\("feedback_rating", null\)/);
  assert.match(edge, /conversation_closed_at: now/);
  assert.match(edge, /order_stage\.neq\.delivered,feedback_at\.is\.null/);
  assert.match(membershipUi, /membership_feedback/);
  assert.match(membershipUi, /👍 لایک/);
  assert.match(membershipUi, /👎 دیسلایک/);
  assert.match(adminUi, /پس از ثبت بازخورد، سفارش و اتاق از صف مدیر خارج می‌شوند/);
});

test('membership payment confirmation requires a user payment report', () => {
  const adminUi = readFileSync(new URL('../site/assets/js/admin-subscriptions.js', import.meta.url), 'utf8');
  assert.ok(edge.includes('order.data.order_stage !== "payment_reported"'));
  assert.ok(edge.includes('.eq("order_stage", previousStage)'));
  assert.ok(adminUi.includes("if(order.order_stage==='payment_reported')"));
  assert.ok(adminUi.includes("if(order.order_stage==='quoted')"));
  assert.ok(!adminUi.includes("if(['quoted','payment_reported'].includes(order.order_stage))"));
});

test('membership payment starts the 10-hour auto-confirmation and 14-day inactive conversation expiry', () => {
  const automation = readFileSync(new URL('../supabase/migrations/202612220001_membership_auto_confirm_and_chat_retention.sql', import.meta.url), 'utf8');
  assert.match(edge, /membership_report_payment/);
  assert.match(edge, /membership_admin_confirm_payment/);
  assert.match(automation, /delivery_due_at <= now\(\)/);
  assert.match(automation, /interval '14 days'/);
  assert.match(automation, /conversation_closed_at=now\(\)/);
  assert.match(automation, /delete from public\.community_membership_messages/);
  assert.match(automation, /cron\.alter_job\(11, schedule => '\* \* \* \* \*'\)/);
  assert.doesNotMatch(automation, /48 hours/);
});

test('21-day renewal pricing resets after six months and caps at 1.8 million toman', () => {
  assert.match(membershipPricing, /last_21d_expires_at \+ interval '6 months' >= now\(\)/);
  assert.match(membershipPricing, /least\(v_state\.last_21d_price_toman \+ 350000,1800000\)/);
  assert.match(membershipPricing, /750000/);
});
