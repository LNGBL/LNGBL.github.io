import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

const ORIGIN = "https://lngbl.github.io";
const headers = {
  "Access-Control-Allow-Origin": ORIGIN,
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff"
};
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers });
const fail = (message: string, status = 400) => reply({ ok: false, error: message }, status);

function validIso(value: unknown): value is string {
  return typeof value === "string" && Number.isFinite(Date.parse(value));
}
function roundToman(value: number) {
  return Math.max(0, Math.round(value));
}
async function requireAdmin(req: Request) {
  const url = Deno.env.get("SUPABASE_URL");
  const anon = Deno.env.get("SUPABASE_ANON_KEY");
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !anon || !service) throw new Error("SERVER_CONFIGURATION_ERROR");
  const authorization = req.headers.get("Authorization") || "";
  const token = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
  if (!token) throw new Error("AUTH_REQUIRED");
  const auth = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await auth.auth.getUser(token);
  if (error || !data.user) throw new Error("AUTH_REQUIRED");
  const db = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
  const admin = await db.from("platform_admins").select("role").eq("user_id", data.user.id).maybeSingle();
  if (admin.error || !admin.data) throw new Error("ADMIN_UNAUTHORIZED");
  return { db, user: data.user, role: String(admin.data.role || "admin") };
}
async function countSuccessfulBuyers(db: any, marketId: "A" | "B", productId: string, start: string, end: string) {
  const memberships = await db.from("economy_market_memberships")
    .select("user_id").eq("market_id", marketId);
  if (memberships.error) throw new Error("MARKET_LOOKUP_FAILED");
  const members = new Set((memberships.data || []).map((row: any) => row.user_id));
  if (!members.size) return 0;
  const buyers = new Set<string>();
  for (let offset = 0; offset < 50000; offset += 1000) {
    const orders = await db.from("subscription_requests")
      .select("requester_user_id,learner_user_id,product_ids")
      .not("payment_confirmed_at", "is", null)
      .gte("payment_confirmed_at", start)
      .lt("payment_confirmed_at", end)
      .order("payment_confirmed_at", { ascending: true })
      .order("id", { ascending: true })
      .range(offset, offset + 999);
    if (orders.error) throw new Error("ORDER_METRICS_LOOKUP_FAILED");
    for (const order of orders.data || []) {
      const buyer = order.requester_user_id || order.learner_user_id;
      if (buyer && members.has(buyer) && Array.isArray(order.product_ids) && order.product_ids.includes(productId)) {
        buyers.add(buyer);
      }
    }
    if ((orders.data || []).length < 1000) return buyers.size;
  }
  throw new Error("ORDER_METRICS_WINDOW_TOO_LARGE");
}
async function evaluatePrice(db: any, body: Record<string, unknown>) {
  const marketId = body.market_id;
  const productId = String(body.product_id || "");
  const start = body.period_start;
  const end = body.period_end;
  if ((marketId !== "A" && marketId !== "B") || !productId || !validIso(start) || !validIso(end) || Date.parse(end) <= Date.parse(start)) {
    throw new Error("INVALID_PRICE_EVALUATION_INPUT");
  }
  const rulesResult = await db.from("economy_pricing_rules").select("*").eq("market_id", marketId).single();
  const priceResult = await db.from("economy_product_prices").select("*").eq("market_id", marketId).eq("product_id", productId).single();
  if (rulesResult.error || priceResult.error) throw new Error("PRICE_CONFIGURATION_MISSING");
  const rules = rulesResult.data;
  const price = priceResult.data;
  if (!rules.enabled) return { market_id: marketId, product_id: productId, changed: false, reason: "automation_disabled" };
  const buyers = await countSuccessfulBuyers(db, marketId, productId, start, end);
  const oldPrice = Number(price.current_price_irt);
  let newPrice = oldPrice;
  let reason = "no_change";
  if (buyers >= Number(rules.popularity_buyer_threshold)) {
    newPrice = roundToman(oldPrice * (1 + Number(rules.increase_step_pct) / 100));
    if (rules.max_lifetime_increase_pct !== null) {
      const cap = roundToman(Number(price.base_price_irt) * (1 + Number(rules.max_lifetime_increase_pct) / 100));
      newPrice = Math.min(newPrice, cap);
    }
    if (newPrice > oldPrice) reason = "popularity_increase";
    else reason = "no_change";
  } else if (buyers <= Number(rules.low_sales_buyer_threshold) && Number(rules.low_sales_drop_pct) > 0) {
    const candidate = roundToman(oldPrice * (1 - Number(rules.low_sales_drop_pct) / 100));
    if (price.unit_cost_irt !== null && candidate < Number(price.unit_cost_irt)) {
      reason = "cost_floor_protected";
    } else {
      newPrice = candidate;
      reason = newPrice < oldPrice ? "low_sales_adjustment" : "no_change";
    }
  }
  const changePct = oldPrice ? ((newPrice - oldPrice) * 100) / oldPrice : 0;
  if (newPrice !== oldPrice) {
    const update = await db.from("economy_product_prices")
      .update({ current_price_irt: newPrice, updated_at: new Date().toISOString() })
      .eq("market_id", marketId).eq("product_id", productId).eq("current_price_irt", oldPrice)
      .select("product_id").maybeSingle();
    if (update.error || !update.data) throw new Error("PRICE_CONCURRENT_UPDATE");
  }
  const event = await db.from("economy_price_events").insert({
    market_id: marketId, product_id: productId, period_start: start, period_end: end,
    successful_buyer_count: buyers, old_price_irt: oldPrice, new_price_irt: newPrice,
    change_pct: changePct, reason: reason === "cost_floor_protected" ? "no_change" : reason
  });
  if (event.error) throw new Error("PRICE_AUDIT_WRITE_FAILED");
  return { market_id: marketId, product_id: productId, buyers, old_price_irt: oldPrice, new_price_irt: newPrice, change_pct: changePct, reason };
}
async function evaluatePlanX(db: any, body: Record<string, unknown>) {
  const productId = String(body.product_id || "");
  const cycle = Number(body.cycle_number);
  if (!productId || !Number.isInteger(cycle) || cycle < 1 || cycle > 2) throw new Error("INVALID_PLAN_X_INPUT");
  const config = await db.from("economy_plan_x_rules").select("*").eq("product_id", productId).single();
  const price = await db.from("economy_product_prices").select("current_price_irt").eq("market_id", "B").eq("product_id", productId).single();
  if (config.error || price.error) throw new Error("PLAN_X_CONFIGURATION_MISSING");
  const rule = config.data;
  const marketPrice = Number(price.data.current_price_irt);
  const threshold = Number(rule.thresholds_irt[cycle - 1]);
  let outcome = "review_required";
  let payable = marketPrice;
  let support = 0;
  if (!rule.enabled) outcome = "exited";
  else if (marketPrice < threshold) outcome = "exited";
  else if (rule.unit_cost_irt === null || rule.minimum_margin_irt === null) outcome = "blocked_cost_floor";
  else if (Number(rule.reset_payable_price_irt) < Number(rule.unit_cost_irt) + Number(rule.minimum_margin_irt)) outcome = "blocked_cost_floor";
  else if (rule.auto_review) {
    outcome = "eligible";
    payable = Number(rule.reset_payable_price_irt);
    support = Math.max(0, marketPrice - payable);
  }
  const prior = await db.from("economy_plan_x_events").select("*")
    .eq("product_id", productId).eq("cycle_number", cycle).maybeSingle();
  if (prior.error) throw new Error("PLAN_X_AUDIT_READ_FAILED");
  if (prior.data) return { ...prior.data, already_evaluated: true };
  const saved = await db.from("economy_plan_x_events").insert({
    product_id: productId, market_id: "B", cycle_number: cycle, threshold_irt: threshold,
    market_price_irt: marketPrice, payable_price_irt: payable, support_amount_irt: support, outcome
  });
  if (saved.error) throw new Error("PLAN_X_AUDIT_WRITE_FAILED");
  return { product_id: productId, market_id: "B", cycle_number: cycle, market_price_irt: marketPrice, payable_price_irt: payable, support_amount_irt: support, outcome };
}
async function awardLn(db: any, body: Record<string, unknown>) {
  const orderId = String(body.order_id || "");
  if (!/^[0-9a-f-]{36}$/i.test(orderId)) throw new Error("INVALID_ORDER_ID");
  const policy = await db.from("ln_token_policy").select("*").eq("singleton", true).single();
  if (policy.error || !policy.data) throw new Error("LN_POLICY_MISSING");
  if (!policy.data.enabled || policy.data.reward_ln_per_successful_purchase === null) {
    return { issued: false, reason: "ln_rewards_disabled" };
  }
  const order = await db.from("subscription_requests")
    .select("id,requester_user_id,learner_user_id,payment_confirmed_at")
    .eq("id", orderId).single();
  if (order.error || !order.data || !order.data.payment_confirmed_at) throw new Error("ORDER_NOT_CONFIRMED");
  const userId = order.data.requester_user_id || order.data.learner_user_id;
  if (!userId) throw new Error("ORDER_USER_MISSING");
  const amount = Number(policy.data.reward_ln_per_successful_purchase);
  if (!Number.isFinite(amount) || amount <= 0) return { issued: false, reason: "ln_reward_amount_not_configured" };
  const inserted = await db.from("ln_token_ledger").insert({
    user_id: userId, order_id: orderId, entry_type: "purchase_reward",
    amount_ln: amount, idempotency_key: "purchase:" + orderId,
    metadata: { source: "confirmed_subscription_order" }
  });
  if (inserted.error?.code === "23505") return { issued: false, reason: "already_issued" };
  if (inserted.error) throw new Error("LN_LEDGER_WRITE_FAILED");
  return { issued: true, user_id: userId, amount_ln: amount };
}
Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers });
  if (req.method !== "POST") return fail("METHOD_NOT_ALLOWED", 405);
  const origin = req.headers.get("Origin");
  if (origin && origin !== ORIGIN) return fail("ORIGIN_NOT_ALLOWED", 403);
  try {
    const { db, role } = await requireAdmin(req);
    const body = await req.json();
    let result: unknown;
    switch (body.action) {
      case "evaluate_price": result = await evaluatePrice(db, body); break;
      case "evaluate_plan_x": result = await evaluatePlanX(db, body); break;
      case "award_ln": result = await awardLn(db, body); break;
      case "admin_snapshot": {
        const [rules, prices, planX, ln] = await Promise.all([
          db.from("economy_pricing_rules").select("*").order("market_id"),
          db.from("economy_product_prices").select("*").order("market_id").order("product_id"),
          db.from("economy_plan_x_rules").select("*").order("product_id"),
          db.from("ln_token_policy").select("*").eq("singleton", true).single()
        ]);
        if (rules.error || prices.error || planX.error || ln.error) throw new Error("ECONOMY_SNAPSHOT_FAILED");
        result = { pricing_rules: rules.data, product_prices: prices.data, plan_x_rules: planX.data, ln_policy: ln.data };
        break;
      }
      default: return fail("UNKNOWN_ACTION");
    }
    return reply({ ok: true, role, result });
  } catch (error) {
    const message = error instanceof Error ? error.message : "INTERNAL_ERROR";
    const status = message === "AUTH_REQUIRED" ? 401 : message === "ADMIN_UNAUTHORIZED" ? 403 : 400;
    return fail(message, status);
  }
});
