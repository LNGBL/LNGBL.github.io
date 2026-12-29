import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

const ORIGIN = "https://lngbl.github.io";
const BUCKET = "langblue-payment-receipts";
const PAID_PLANS = new Set(["irt_21d","irt_1m","irt_3m","irt_6m","irt_12m"]);
const COMMUNITY_PLAN_IDS = new Set(["community_21d","community_3m","community_6m","community_12m"]);
const HEADERS = {
  "Access-Control-Allow-Origin": ORIGIN,
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-langblue-worker-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
  "Cache-Control": "no-store, no-cache, must-revalidate, private",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "no-referrer"
};
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: HEADERS });
const sha256 = async (value: string) => {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, "0")).join("");
};
const hashIp = async (ip: string) => {
  const secret = Deno.env.get("LANGBLUE_IP_HASH_KEY") || "";
  const key = await crypto.subtle.importKey("raw", fromHex(secret, "IP_HASH_KEY_NOT_CONFIGURED"), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const digest = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(ip));
  return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, "0")).join("");
};
const fromHex = (hex: string, missingError = "CODE_VAULT_KEY_NOT_CONFIGURED") => {
  if (!/^[0-9a-f]{64}$/i.test(hex)) throw new Error(missingError);
  return Uint8Array.from(hex.match(/.{2}/g)!, (part) => parseInt(part, 16));
};
const toBase64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
const fromBase64 = (value: string) => Uint8Array.from(atob(value), (c) => c.charCodeAt(0));

async function vaultKey() {
  const raw = Deno.env.get("LANGBLUE_CODE_VAULT_KEY") || "";
  return await crypto.subtle.importKey("raw", fromHex(raw), { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
}
async function encryptCode(code: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await vaultKey(), new TextEncoder().encode(code));
  return { iv: toBase64(iv), ciphertext: toBase64(new Uint8Array(encrypted)) };
}
async function decryptCode(ciphertext: string, iv: string) {
  const plain = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: fromBase64(iv) },
    await vaultKey(),
    fromBase64(ciphertext)
  );
  return new TextDecoder().decode(plain);
}
function generateActivationCode() {
  const bytes = crypto.getRandomValues(new Uint8Array(18));
  return "LB-" + Array.from(bytes).map((b) => b.toString(16).padStart(2, "0")).join("").toUpperCase();
}
function contactWindowOpen(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Tehran",
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23"
  }).formatToParts(now);
  const values = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  const minute = Number(values.hour) * 60 + Number(values.minute);
  return (values.weekday === "Thu" && minute >= 20 * 60 && minute < 23 * 60)
    || (values.weekday === "Fri" && minute >= 18 * 60 && minute < 24 * 60);
}
function trustedIranIp(req: Request) {
  // These headers must be overwritten by the trusted Cloudflare/Supabase ingress.
  // Never accept a country or IP supplied in JSON or an arbitrary client header.
  const country = (req.headers.get("cf-ipcountry") || "").trim().toUpperCase();
  const ip = (req.headers.get("cf-connecting-ip") || "").trim();
  if (country !== "IR" || !ip || ip.length > 64 || /[,\s]/.test(ip)) {
    throw new Error("IRAN_IP_REQUIRED");
  }
  return { country, ip };
}
const MAX_REQUEST_BODY_BYTES = 16 * 1024;
async function readJson(req: Request) {
  const declaredLength = Number(req.headers.get("content-length") || "0");
  if (Number.isFinite(declaredLength) && declaredLength > MAX_REQUEST_BODY_BYTES) {
    throw new Error("REQUEST_TOO_LARGE");
  }
  const reader = req.body?.getReader();
  if (!reader) throw new Error("INVALID_JSON");
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_REQUEST_BODY_BYTES) {
      await reader.cancel();
      throw new Error("REQUEST_TOO_LARGE");
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  let parsed: unknown;
  try { parsed = JSON.parse(new TextDecoder().decode(bytes)); }
  catch { throw new Error("INVALID_JSON"); }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("INVALID_JSON");
  return parsed as Record<string, any>;
}
function safeError(error: unknown) {
  const message = error instanceof Error ? error.message : "INTERNAL_ERROR";
  const allowed = new Set([
    "AUTH_REQUIRED","ADMIN_UNAUTHORIZED","IRAN_IP_REQUIRED","IP_BLOCKED","IP_IDENTITY_UNAVAILABLE",
    "PLAN_UNAVAILABLE","PRODUCT_UNAVAILABLE","INVALID_PRODUCTS","IRAN_ONLY","CODE_VAULT_ENTRY_MISSING","INVALID_INITIAL_IMAGE",
    "INITIAL_IMAGE_MISSING","INVALID_REQUEST_HASH","ORDER_NOT_FOUND","INVALID_ORDER_STAGE",
    "CONTACT_WINDOW_CLOSED","CAPACITY_WAITLISTED","QUOTE_REQUIRED","PAYMENT_RECEIPT_REQUIRED",
    "PAYMENT_NOT_CONFIRMED","AUTO_DELIVERY_NOT_DUE","NO_MATCHING_CODE_STOCK","NO_MATCHING_COMMUNITY_CODE",
    "CODE_VAULT_KEY_NOT_CONFIGURED","IP_HASH_KEY_NOT_CONFIGURED","IP_RATE_LIMITED","CODE_NOT_FOUND_OR_INACTIVE","CODE_ALREADY_INVENTORIED",
    "CODE_PLAN_MISMATCH","INVALID_AMOUNT","RECEIPT_PATH_INVALID","RECEIPT_FILE_MISSING",
    "RANDOM_SELECTION_ALREADY_DONE","WEEK_NOT_FOUND","WEEK_NOT_CURRENT","OPEN_ORDER_EXISTS","CONVERSATION_CLOSED",
    "RATE_LIMITED","RATE_LIMIT_UNAVAILABLE","REQUEST_TOO_LARGE","REQUEST_NOT_ALLOWED","METHOD_NOT_ALLOWED",
    "INVALID_FEEDBACK","FEEDBACK_NOT_AVAILABLE","FEEDBACK_ALREADY_SUBMITTED"
  ]);
  return allowed.has(message) ? message : "INTERNAL_ERROR";
}
async function authUser(req: Request, url: string, anon: string) {
  const header = req.headers.get("Authorization") || "";
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (!token) throw new Error("AUTH_REQUIRED");
  const auth = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
  const result = await auth.auth.getUser(token);
  if (result.error || !result.data.user) throw new Error("AUTH_REQUIRED");
  return result.data.user;
}
async function requireIranAndNotBlocked(req: Request, db: any) {
  const { country, ip } = trustedIranIp(req);
  const ipHash = await hashIp(ip);
  const denied = await db.from("subscription_ip_denylist").select("ip_hash").eq("ip_hash", ipHash).eq("active", true).maybeSingle();
  if (denied.error) throw new Error("INTERNAL_ERROR");
  if (denied.data) throw new Error("IP_BLOCKED");
  return { country, ipHash };
}
async function isAdmin(db: any, userId: string) {
  const grant = await db.from("platform_admins").select("role").eq("user_id", userId).maybeSingle();
  if (grant.error) throw new Error("INTERNAL_ERROR");
  if (!grant.data) throw new Error("ADMIN_UNAUTHORIZED");
  return grant.data.role as string;
}
async function enforceRateLimit(db: any, scope: string, userId: string, limit: number, windowSeconds: number) {
  const keyHash = await sha256("langblue:" + scope + ":" + userId);
  const result = await db.rpc("langblue_consume_rate_limit", {
    p_key_hash: keyHash, p_limit: limit, p_window_seconds: windowSeconds
  });
  if (result.error) throw new Error("RATE_LIMIT_UNAVAILABLE");
  if (result.data !== true) throw new Error("RATE_LIMITED");
}
async function audit(db: any, requestId: string, actorId: string | null, eventType: string, previous: string | null, next: string | null, metadata: Record<string, unknown> = {}) {
  const result = await db.from("subscription_order_events").insert({
    request_id: requestId, actor_user_id: actorId, event_type: eventType,
    previous_stage: previous, new_stage: next, metadata
  });
  if (result.error) throw new Error("INTERNAL_ERROR");
}
async function orderCode(db: any, requestId: string, adminId: string | null, auto: boolean) {
  const result = await db.rpc("subscription_order_claim_code", {
    p_request_id: requestId, p_admin_user_id: adminId, p_auto: auto
  });
  if (result.error) throw new Error(result.error.message.includes("NO_MATCHING_CODE_STOCK") ? "NO_MATCHING_CODE_STOCK" : "INTERNAL_ERROR");
  const row = result.data;
  if (!row?.ciphertext || !row?.iv) throw new Error("INTERNAL_ERROR");
  return { code: await decryptCode(row.ciphertext, row.iv), activation_code_ref: row.activation_code_ref };
}


async function membershipMessage(db: any, orderId: string, senderId: string, body: string) {
  const clean = String(body || "").trim();
  if (!clean || clean.length > 5000) throw new Error("INVALID_MESSAGE");
  const state = await db.from("community_membership_orders")
    .select("conversation_closed_at").eq("id", orderId).maybeSingle();
  if (state.error || !state.data) throw new Error("INTERNAL_ERROR");
  if (state.data.conversation_closed_at) throw new Error("CONVERSATION_CLOSED");
  const saved = await db.from("community_membership_messages").insert({
    order_id: orderId, sender_user_id: senderId, body: clean
  });
  if (saved.error) throw new Error("INTERNAL_ERROR");
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: HEADERS });
  if (req.method !== "POST") return reply({ ok: false, error: "METHOD_NOT_ALLOWED" }, 405);
  const actionOrigin = req.headers.get("Origin");
  if (actionOrigin !== ORIGIN && actionOrigin !== null) return reply({ ok: false, error: "REQUEST_NOT_ALLOWED" }, 403);

  const url = Deno.env.get("SUPABASE_URL");
  const anon = Deno.env.get("SUPABASE_ANON_KEY");
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !anon || !service) return reply({ ok: false, error: "SERVER_CONFIGURATION_ERROR" }, 500);
  const db: any = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });

  let body: Record<string, any>;
  try { body = await readJson(req); } catch (error) { return reply({ ok: false, error: safeError(error) }, 400); }
  const action = String(body.action || "");

  try {
    if (action === "process_due") {
      const supplied = req.headers.get("x-langblue-worker-secret") || "";
      const workerAuth = await db.rpc("langblue_validate_subscription_worker_secret", { p_secret: supplied });
      if (!supplied || workerAuth.error || workerAuth.data !== true) {
        return reply({ ok: false, error: "WORKER_UNAUTHORIZED" }, 403);
      }
      const rollover = await db.rpc("subscription_order_rollover_waitlist");
      if (rollover.error) throw new Error("INTERNAL_ERROR");
      const due = await db.from("subscription_requests")
        .select("id,order_stage,delivery_attempts")
        .eq("auto_delivery_enabled", true)
        .lte("auto_delivery_due_at", new Date().toISOString())
        .is("activation_code_ref", null)
        .in("order_stage", ["delivery_wait","delivery_blocked"])
        .order("auto_delivery_due_at", { ascending: true })
        .limit(30);
      if (due.error) throw new Error("INTERNAL_ERROR");
      let assigned = 0, stockBlocked = 0;
      for (const order of due.data || []) {
        const attempt = await db.from("subscription_requests")
          .update({ last_delivery_attempt_at: new Date().toISOString(), delivery_attempts: (order.delivery_attempts || 0) + 1 })
          .eq("id", order.id);
        if (attempt.error) console.warn("Unable to record delivery attempt", order.id);
        try {
          await orderCode(db, order.id, null, true);
          assigned++;
        } catch (error) {
          if (safeError(error) === "NO_MATCHING_CODE_STOCK") {
            stockBlocked++;
            await db.from("subscription_requests").update({
              order_stage: "delivery_blocked",
              last_delivery_error: "NO_MATCHING_CODE_STOCK",
              last_delivery_attempt_at: new Date().toISOString()
            }).eq("id", order.id).is("activation_code_ref", null);
            await audit(db, order.id, null, "auto_delivery_stock_unavailable", order.order_stage, "delivery_blocked");
          } else {
            console.error("Automatic code assignment failed", order.id, safeError(error));
          }
        }
      }
      const membershipDue = await db.from("community_membership_orders")
        .select("id,requester_user_id,plan_id,order_stage,delivery_due_at")
        .lte("delivery_due_at", new Date().toISOString())
        .in("order_stage", ["delivery_wait","delivery_blocked"])
        .order("delivery_due_at", { ascending: true })
        .limit(30);
      if (membershipDue.error) throw new Error("INTERNAL_ERROR");
      let membershipChecked = 0, membershipDelivered = 0, membershipBlocked = 0;
      for (const order of membershipDue.data || []) {
        membershipChecked++;
        try {
          const claimed = await db.rpc("community_membership_claim_code", { p_order_id: order.id });
          if (claimed.error) {
            if (claimed.error.message.includes("NO_MATCHING_COMMUNITY_CODE")) {
              membershipBlocked++;
              await db.from("community_membership_orders").update({
                order_stage: "delivery_blocked", updated_at: new Date().toISOString()
              }).eq("id", order.id).in("order_stage", ["delivery_wait","delivery_blocked"]);
              continue;
            }
            throw new Error("INTERNAL_ERROR");
          }
          if (!claimed.data?.ciphertext || !claimed.data?.iv) throw new Error("INTERNAL_ERROR");
          const code = await decryptCode(claimed.data.ciphertext, claimed.data.iv);
          const delivered = await db.rpc("community_membership_mark_code_delivered", {
            p_order_id: order.id, p_code: code
          });
          if (delivered.error) throw new Error("INTERNAL_ERROR");
          membershipDelivered++;
        } catch (error) {
          console.error("Automatic community membership code delivery failed", order.id, safeError(error));
        }
      }
      return reply({
        ok: true, checked: due.data?.length || 0, assigned, stock_blocked: stockBlocked,
        membership_checked: membershipChecked, membership_codes_delivered: membershipDelivered,
        membership_stock_blocked: membershipBlocked, rollover: rollover.data
      });
    }

    const user = await authUser(req, url, anon);
    const role = await isAdmin(db, user.id).catch((error) => {
      if (action.startsWith("admin_") || action.startsWith("membership_admin_")) throw error;
      return null;
    });

    if (action === "community_membership_catalog") {
      await enforceRateLimit(db, "membership-catalog-minute", user.id, 60, 60);
      const result = await db.rpc("community_membership_quote", { p_user_id: user.id });
      if (result.error) throw new Error("INTERNAL_ERROR");
      return reply({ ok: true, plans: result.data || [] });
    }
    if (action === "membership_create_order") {
      await enforceRateLimit(db, "membership-create-day", user.id, 5, 86400);
      const planId = String(body.planId || "");
      const quoted = await db.rpc("community_membership_quote", { p_user_id: user.id });
      if (quoted.error) throw new Error("INTERNAL_ERROR");
      const plan = (quoted.data || []).find((p: any) => p.plan_id === planId);
      if (!plan) throw new Error("PLAN_UNAVAILABLE");
      const official = await db.from("community_profiles").select("id").eq("public_id", "LB-C8F5670A").single();
      if (official.error || !official.data) throw new Error("INTERNAL_ERROR");
      const created = await db.from("community_membership_orders").insert({
        requester_user_id: user.id, official_user_id: official.data.id,
        plan_id: planId, plan_price_toman: plan.price_toman,
        requested_items: "در انتظار توضیحات کاربر", quantity: "در انتظار تعیین مقدار"
      }).select("id,request_ref,plan_id,plan_price_toman,order_stage,created_at").single();
      if (created.error) throw new Error("INTERNAL_ERROR");
      await membershipMessage(db, created.data.id, official.data.id,
        "درخواست شما ثبت شد. لطفاً در همین گفت‌وگو بنویسید چه محصول یا خدمتی می‌خواهید و چه مقدار نیاز دارید. پس از بررسی، مبلغ نهایی و اطلاعات پرداخت را همین‌جا اعلام می‌کنیم.");
      return reply({ ok: true, order: created.data });
    }

    if (action === "membership_thread") {
      await enforceRateLimit(db, "membership-thread-minute", user.id, 30, 60);
      const orders = await db.from("community_membership_orders")
        .select("id,request_ref,plan_id,plan_price_toman,renewal_count,requested_items,quantity,order_stage,quote_toman,payment_instructions,payment_reported_at,payment_confirmed_at,delivery_due_at,delivered_at,conversation_closed_at,feedback_rating,feedback_at,created_at")
        .eq("requester_user_id", user.id).order("created_at", { ascending: false }).limit(20);
      if (orders.error) throw new Error("INTERNAL_ERROR");
      const ids = (orders.data || []).map((o: any) => o.id);
      const messages = ids.length ? await db.from("community_membership_messages")
        .select("id,order_id,sender_user_id,body,created_at").in("order_id", ids).order("created_at", { ascending: true }).limit(500)
        : { data: [], error: null };
      if (messages.error) throw new Error("INTERNAL_ERROR");
      return reply({ ok: true, orders: orders.data || [], messages: messages.data || [] });
    }

    if (action === "membership_send_message") {
      await enforceRateLimit(db, "membership-message-minute", user.id, 12, 60);
      await enforceRateLimit(db, "membership-message-hour", user.id, 100, 3600);
      const orderId = String(body.orderId || "");
      const message = String(body.message || "").trim();
      const order = await db.from("community_membership_orders")
        .select("id,requester_user_id,official_user_id,order_stage").eq("id", orderId).maybeSingle();
      if (order.error || !order.data || (order.data.requester_user_id !== user.id && !role)) throw new Error("ORDER_NOT_FOUND");
      const item = String(body.item || "").trim();
      const quantity = String(body.quantity || "").trim();
      const combined = item && quantity ? "محصول یا خدمت: " + item + "\\nمقدار: " + quantity + (message ? "\\nتوضیحات: " + message : "") : message;
      await membershipMessage(db, orderId, user.id, combined);
      if (order.data.requester_user_id === user.id && item && quantity) {
        const updated = await db.from("community_membership_orders").update({
          requested_items: item.slice(0, 5000), quantity: quantity.slice(0, 300), updated_at: new Date().toISOString()
        }).eq("id", orderId);
        if (updated.error) throw new Error("INTERNAL_ERROR");
      }
      return reply({ ok: true });
    }

    if (action === "membership_report_payment") {
      await enforceRateLimit(db, "membership-payment-report-hour", user.id, 5, 3600);
      const orderId = String(body.orderId || "");
      const order = await db.from("community_membership_orders").select("id,requester_user_id,order_stage")
        .eq("id", orderId).eq("requester_user_id", user.id).maybeSingle();
      if (order.error || !order.data) throw new Error("ORDER_NOT_FOUND");
      if (order.data.order_stage !== "quoted") throw new Error("INVALID_ORDER_STAGE");
      const updated = await db.from("community_membership_orders").update({
        order_stage: "payment_reported", payment_reported_at: new Date().toISOString(), updated_at: new Date().toISOString()
      }).eq("id", orderId).eq("order_stage", "quoted").select("id").maybeSingle();
      if (updated.error || !updated.data) throw new Error("INVALID_ORDER_STAGE");
      await membershipMessage(db, orderId, user.id, "پرداخت را انجام داده‌ام؛ لطفاً واریز را بررسی و تأیید کنید.");
      return reply({ ok: true });
    }

    if (action === "membership_feedback") {
      await enforceRateLimit(db, "membership-feedback-hour", user.id, 10, 3600);
      const orderId = String(body.orderId || "");
      const rating = String(body.rating || "");
      if (!["like","dislike"].includes(rating)) throw new Error("INVALID_FEEDBACK");
      const now = new Date().toISOString();
      const saved = await db.from("community_membership_orders").update({
        feedback_rating: rating,
        feedback_at: now,
        conversation_closed_at: now,
        updated_at: now
      }).eq("id", orderId)
        .eq("requester_user_id", user.id)
        .eq("order_stage", "delivered")
        .is("feedback_rating", null)
        .select("id").maybeSingle();
      if (saved.error) throw new Error("INTERNAL_ERROR");
      if (!saved.data) {
        const existing = await db.from("community_membership_orders")
          .select("order_stage,feedback_rating").eq("id", orderId)
          .eq("requester_user_id", user.id).maybeSingle();
        if (existing.error || !existing.data || existing.data.order_stage !== "delivered") {
          throw new Error("FEEDBACK_NOT_AVAILABLE");
        }
        throw new Error("FEEDBACK_ALREADY_SUBMITTED");
      }
      return reply({ ok: true, feedback_rating: rating, archived: true });
    }

    if (action === "membership_admin_queue") {
      if (!role) throw new Error("ADMIN_UNAUTHORIZED");
      await enforceRateLimit(db, "membership-admin-queue-minute", user.id, 30, 60);
      const orders = await db.from("community_membership_orders")
        .select("id,request_ref,requester_user_id,plan_id,plan_price_toman,renewal_count,requested_items,quantity,order_stage,quote_toman,payment_instructions,payment_reported_at,payment_confirmed_at,delivery_due_at,delivered_at,conversation_closed_at,feedback_rating,feedback_at,created_at")
        .or("order_stage.neq.delivered,feedback_at.is.null")
        .order("created_at", { ascending: false }).limit(100);
      if (orders.error) throw new Error("INTERNAL_ERROR");
      const ids = (orders.data || []).map((o: any) => o.id);
      const messages = ids.length ? await db.from("community_membership_messages")
        .select("id,order_id,sender_user_id,body,created_at").in("order_id", ids).order("created_at", { ascending: true }).limit(1000)
        : { data: [], error: null };
      if (messages.error) throw new Error("INTERNAL_ERROR");
      const users = [...new Set((orders.data || []).map((o: any) => o.requester_user_id))];
      const profiles = users.length ? await db.from("community_profiles")
        .select("id,public_id,username,display_name").in("id", users) : { data: [], error: null };
      if (profiles.error) throw new Error("INTERNAL_ERROR");
      const map = new Map((profiles.data || []).map((p: any) => [p.id, p]));
      return reply({ ok: true, orders: (orders.data || []).map((o: any) => ({...o, account: map.get(o.requester_user_id)})), messages: messages.data || [] });
    }

    if (action === "membership_admin_quote") {
      if (!role) throw new Error("ADMIN_UNAUTHORIZED");
      await enforceRateLimit(db, "membership-admin-quote-minute", user.id, 10, 60);
      const orderId = String(body.orderId || "");
      const amount = Number(body.amountToman);
      const instructions = String(body.paymentInstructions || "").trim();
      if (!Number.isSafeInteger(amount) || amount <= 0 || !instructions || instructions.length > 1000) throw new Error("INVALID_AMOUNT");
      const order = await db.from("community_membership_orders").select("order_stage").eq("id", orderId).maybeSingle();
      if (order.error || !order.data || !["requested","quoted"].includes(order.data.order_stage)) throw new Error("INVALID_ORDER_STAGE");
      const updated = await db.from("community_membership_orders").update({
        quote_toman: amount, payment_instructions: instructions, order_stage: "quoted", updated_at: new Date().toISOString()
      }).eq("id", orderId).select("id").single();
      if (updated.error) throw new Error("INTERNAL_ERROR");
      await membershipMessage(db, orderId, user.id, "مبلغ نهایی: " + amount.toLocaleString("fa-IR") + " تومان\nاطلاعات پرداخت:\n" + instructions);
      return reply({ ok: true });
    }

    if (action === "membership_admin_confirm_payment") {
      if (!role) throw new Error("ADMIN_UNAUTHORIZED");
      await enforceRateLimit(db, "membership-admin-confirm-minute", user.id, 10, 60);
      const orderId = String(body.orderId || "");
      const order = await db.from("community_membership_orders").select("order_stage,official_user_id").eq("id", orderId).maybeSingle();
      if (order.error || !order.data || order.data.order_stage !== "payment_reported") throw new Error("INVALID_ORDER_STAGE");
      const previousStage = order.data.order_stage;
      const now = new Date();
      const due = new Date(now.getTime() + 10 * 60 * 60 * 1000);
      const updated = await db.from("community_membership_orders").update({
        order_stage: "delivery_wait", payment_confirmed_at: now.toISOString(),
        delivery_due_at: due.toISOString(), reminder_sent_at: null, updated_at: now.toISOString()
      }).eq("id", orderId).eq("order_stage", previousStage).select("id").single();
      if (updated.error) throw new Error("INTERNAL_ERROR");
      await membershipMessage(db, orderId, user.id, "پرداخت شما توسط ادمین تأیید شد. مهلت ۱۰ ساعته آغاز شده است؛ اگر کد وریفای تا پایان این مهلت ارسال نشده باشد، ربات آن را از مخزن کدها دریافت و در همین گفت‌وگو برای شما ارسال می‌کند.");
      return reply({ ok: true, delivery_due_at: due.toISOString() });
    }

    if (action === "membership_admin_delivered") {
      if (!role) throw new Error("ADMIN_UNAUTHORIZED");
      // A membership order may only become delivered after its reserved code is sent by the worker.
      throw new Error("INVALID_ORDER_STAGE");
    }

    if (action === "membership_admin_send_message") {
      if (!role) throw new Error("ADMIN_UNAUTHORIZED");
      await enforceRateLimit(db, "membership-admin-message-minute", user.id, 30, 60);
      const orderId = String(body.orderId || "");
      const order = await db.from("community_membership_orders").select("id").eq("id", orderId).maybeSingle();
      if (order.error || !order.data) throw new Error("ORDER_NOT_FOUND");
      await membershipMessage(db, orderId, user.id, String(body.message || ""));
      return reply({ ok: true });
    }


    if (action === "catalog") {
      const geo = await requireIranAndNotBlocked(req, db);
      const [plans, products] = await Promise.all([
        db.from("plans").select("id,label,days,months").in("id", [...PAID_PLANS]).eq("active", true).order("days"),
        db.from("products").select("id,label").eq("active", true).order("label")
      ]);
      if (plans.error || products.error) throw new Error("INTERNAL_ERROR");
      return reply({ ok: true, country: geo.country, plans: plans.data || [], products: products.data || [] });
    }

    if (action === "create_order") {
      const geo = await requireIranAndNotBlocked(req, db);
      const planId = String(body.planId || "");
      const productIds = Array.isArray(body.productIds) ? [...new Set(body.productIds.map((x: unknown) => String(x)))] : [];
      const imagePath = String(body.initialImagePath || "");
      if (!PAID_PLANS.has(planId)) throw new Error("PLAN_UNAVAILABLE");
      if (productIds.length < 1 || productIds.length > 7) throw new Error("INVALID_PRODUCTS");
      const requestHash = await sha256(user.id + ":" + crypto.randomUUID());
      const created = await db.rpc("subscription_order_create", {
        p_user_id: user.id, p_plan_id: planId, p_product_ids: productIds,
        p_initial_image_path: imagePath, p_country_code: geo.country,
        p_ip_hash: geo.ipHash, p_request_hash: requestHash
      });
      if (created.error) throw new Error(created.error.code === "23505" ? "OPEN_ORDER_EXISTS" : created.error.message.split(":")[0].trim());
      return reply(created.data);
    }

    if (action === "my_orders") {
      await requireIranAndNotBlocked(req, db);
      const result = await db.from("subscription_requests")
        .select("id,request_ref,plan_id,product_ids,status,amount_irt,order_stage,service_week_start,capacity_status,created_at,contact_requested_at,contact_accepted_at,payment_confirmed_at,auto_delivery_due_at,receipt_path,activation_code_ref,code_assigned_at,code_delivered_at,last_delivery_error")
        .eq("requester_user_id", user.id)
        .order("created_at", { ascending: false }).limit(25);
      if (result.error) throw new Error("INTERNAL_ERROR");
      const orders = [];
      for (const row of result.data || []) {
        let activation_code: string | null = null;
        if (row.activation_code_ref && ["code_ready","delivered"].includes(row.order_stage)) {
          const [vault, codeState] = await Promise.all([
            db.from("subscription_code_vault").select("ciphertext,iv").eq("activation_code_ref", row.activation_code_ref).maybeSingle(),
            db.from("activation_codes").select("uses,active").eq("id", row.activation_code_ref).maybeSingle()
          ]);
          if (vault.error || codeState.error) throw new Error("INTERNAL_ERROR");
          if (vault.data && codeState.data?.active && Number(codeState.data.uses) === 0) {
            activation_code = await decryptCode(vault.data.ciphertext, vault.data.iv);
          }
          await db.from("subscription_requests").update({ code_delivered_at: row.code_delivered_at || new Date().toISOString() }).eq("id", row.id).eq("requester_user_id", user.id);
        }
        orders.push({ ...row, activation_code });
      }
      return reply({ ok: true, orders });
    }

    if (action === "accept_contact") {
      await requireIranAndNotBlocked(req, db);
      if (!contactWindowOpen()) throw new Error("CONTACT_WINDOW_CLOSED");
      const requestId = String(body.requestId || "");
      const current = await db.from("subscription_requests").select("id,order_stage,capacity_status")
        .eq("id", requestId).eq("requester_user_id", user.id).maybeSingle();
      if (current.error || !current.data) throw new Error("ORDER_NOT_FOUND");
      if (current.data.order_stage !== "contact_requested") throw new Error("INVALID_ORDER_STAGE");
      if (!["admitted","random_selected"].includes(current.data.capacity_status)) throw new Error("CAPACITY_WAITLISTED");
      const update = await db.from("subscription_requests").update({
        order_stage: "contact_accepted", contact_accepted_at: new Date().toISOString(), updated_at: new Date().toISOString()
      }).eq("id", requestId).eq("requester_user_id", user.id).eq("order_stage", "contact_requested").select("id").maybeSingle();
      if (update.error || !update.data) throw new Error("INVALID_ORDER_STAGE");
      await audit(db, requestId, user.id, "contact_accepted", "contact_requested", "contact_accepted");
      return reply({ ok: true });
    }

    if (action === "attach_receipt") {
      await requireIranAndNotBlocked(req, db);
      const requestId = String(body.requestId || "");
      const path = String(body.receiptPath || "");
      if (!new RegExp("^" + user.id + "/orders/[0-9a-f-]{36}\\.(jpg|jpeg|png|webp)$", "i").test(path)) throw new Error("RECEIPT_PATH_INVALID");
      const current = await db.from("subscription_requests").select("id,order_stage")
        .eq("id", requestId).eq("requester_user_id", user.id).maybeSingle();
      if (current.error || !current.data) throw new Error("ORDER_NOT_FOUND");
      if (current.data.order_stage !== "awaiting_payment") throw new Error("INVALID_ORDER_STAGE");
      const object = await db.storage.from(BUCKET).list(user.id + "/orders", { search: path.split("/").pop(), limit: 5 });
      if (object.error || !object.data?.some((x: any) => x.name === path.split("/").pop())) throw new Error("RECEIPT_FILE_MISSING");
      const update = await db.from("subscription_requests").update({
        receipt_path: path, receipt_uploaded_at: new Date().toISOString(), updated_at: new Date().toISOString()
      }).eq("id", requestId).eq("requester_user_id", user.id).eq("order_stage", "awaiting_payment").select("id").maybeSingle();
      if (update.error || !update.data) throw new Error("INVALID_ORDER_STAGE");
      await audit(db, requestId, user.id, "payment_receipt_uploaded", "awaiting_payment", "awaiting_payment");
      return reply({ ok: true });
    }

    if (action.startsWith("admin_")) {
      if (!role) throw new Error("ADMIN_UNAUTHORIZED");
      const requestId = String(body.requestId || "");
      if (action === "admin_queue") {
        const rows = await db.from("subscription_requests")
          .select("id,request_ref,requester_user_id,learner_user_id,product_ids,plan_id,status,amount_irt,order_stage,service_week_start,capacity_status,initial_image_path,receipt_path,created_at,contact_requested_at,contact_accepted_at,payment_confirmed_at,auto_delivery_enabled,auto_delivery_due_at,activation_code_ref,last_delivery_error,ip_hash")
          .not("order_stage", "is", null)
          .order("created_at", { ascending: true }).limit(250);
        if (rows.error) throw new Error("INTERNAL_ERROR");
        const ids = [...new Set((rows.data || []).map((r: any) => r.requester_user_id))];
        const profiles = ids.length ? await db.from("profiles").select("id,username,name").in("id", ids) : { data: [], error: null };
        if (profiles.error) throw new Error("INTERNAL_ERROR");
        const profileMap = new Map((profiles.data || []).map((p: any) => [p.id, p]));
        const enriched = [];
        for (const row of rows.data || []) {
          const initial = row.initial_image_path ? await db.storage.from(BUCKET).createSignedUrl(row.initial_image_path, 300) : null;
          const receipt = row.receipt_path ? await db.storage.from(BUCKET).createSignedUrl(row.receipt_path, 300) : null;
          enriched.push({ ...row, account: (() => { const p = profileMap.get(row.requester_user_id) as any; return p ? { ...p, display_name: p.name || p.username } : null; })(),
            initial_image_url: initial?.data?.signedUrl || null, receipt_url: receipt?.data?.signedUrl || null });
        }
        const [week, stock, vault] = await Promise.all([
          db.from("subscription_order_weeks").select("*").order("week_start", { ascending: false }).limit(4),
          db.from("activation_codes").select("plan_id,id").eq("active", true).eq("uses", 0).eq("order_reserved", false),
          db.from("subscription_code_vault").select("activation_code_ref")
        ]);
        if (week.error || stock.error || vault.error) throw new Error("INTERNAL_ERROR");
        const vaulted = new Set((vault.data || []).map((item: any) => item.activation_code_ref));
        const stockCounts: Record<string, number> = Object.fromEntries([...PAID_PLANS].map((planId) => [planId, 0]));
        for (const item of stock.data || []) {
          if (vaulted.has(String(item.id))) stockCounts[item.plan_id] = (stockCounts[item.plan_id] || 0) + 1;
        }
        return reply({ ok: true, orders: enriched, weeks: week.data || [], stock: stockCounts, contact_window_open: contactWindowOpen() });
      }
      if (action === "admin_contact_request") {
        const current = await db.from("subscription_requests").select("id,order_stage,capacity_status")
          .eq("id", requestId).maybeSingle();
        if (current.error || !current.data) throw new Error("ORDER_NOT_FOUND");
        if (!["admitted","random_selected"].includes(current.data.capacity_status)) throw new Error("CAPACITY_WAITLISTED");
        if (!contactWindowOpen()) {
          await db.from("subscription_requests").update({ order_stage: "contact_window_wait", updated_at: new Date().toISOString() })
            .eq("id", requestId).eq("order_stage", "queued");
          throw new Error("CONTACT_WINDOW_CLOSED");
        }
        if (current.data.order_stage !== "queued" && current.data.order_stage !== "contact_window_wait") throw new Error("INVALID_ORDER_STAGE");
        const update = await db.from("subscription_requests").update({
          order_stage: "contact_requested", contact_requested_at: new Date().toISOString(), updated_at: new Date().toISOString()
        }).eq("id", requestId).in("order_stage", ["queued","contact_window_wait"]).select("id").maybeSingle();
        if (update.error || !update.data) throw new Error("INVALID_ORDER_STAGE");
        await audit(db, requestId, user.id, "contact_request_recorded", current.data.order_stage, "contact_requested");
        return reply({ ok: true, contact_window_open: true, direct_message_integration: "NOT_CONNECTED_IN_CURRENT_REPOSITORY" });
      }
      if (action === "admin_set_quote") {
        if (!contactWindowOpen()) throw new Error("CONTACT_WINDOW_CLOSED");
        const amount = Number(body.amountIrt);
        if (!Number.isSafeInteger(amount) || amount <= 0) throw new Error("INVALID_AMOUNT");
        const current = await db.from("subscription_requests").select("order_stage,amount_irt").eq("id", requestId).maybeSingle();
        if (current.error || !current.data) throw new Error("ORDER_NOT_FOUND");
        if (current.data.order_stage !== "contact_accepted") throw new Error("INVALID_ORDER_STAGE");
        const update = await db.from("subscription_requests").update({
          amount_irt: amount, order_stage: "awaiting_payment", updated_at: new Date().toISOString()
        }).eq("id", requestId).eq("order_stage", "contact_accepted").select("id").maybeSingle();
        if (update.error || !update.data) throw new Error("INVALID_ORDER_STAGE");
        await audit(db, requestId, user.id, "quote_set", "contact_accepted", "awaiting_payment", { amount_irt: amount });
        return reply({ ok: true });
      }
      if (action === "admin_confirm_payment") {
        if (!contactWindowOpen()) throw new Error("CONTACT_WINDOW_CLOSED");
        const result = await db.rpc("subscription_order_confirm_payment", {
          p_request_id: requestId, p_admin_user_id: user.id, p_auto_delivery: body.autoDelivery === true
        });
        if (result.error) throw new Error(result.error.message.split(":")[0].trim());
        return reply(result.data);
      }
      if (action === "admin_toggle_auto_delivery") {
        if (!contactWindowOpen()) throw new Error("CONTACT_WINDOW_CLOSED");
        const enabled = body.enabled === true;
        const current = await db.from("subscription_requests").select("order_stage,payment_confirmed_at,auto_delivery_enabled")
          .eq("id", requestId).maybeSingle();
        if (current.error || !current.data) throw new Error("ORDER_NOT_FOUND");
        if (!current.data.payment_confirmed_at || !["payment_confirmed","delivery_wait","delivery_blocked"].includes(current.data.order_stage)) throw new Error("INVALID_ORDER_STAGE");
        const update = await db.from("subscription_requests").update({
          auto_delivery_enabled: enabled,
          auto_delivery_due_at: enabled ? new Date(new Date(current.data.payment_confirmed_at).getTime()+10*60*60*1000).toISOString() : null,
          order_stage: enabled ? "delivery_wait" : "payment_confirmed",
          last_delivery_error: null,
          updated_at: new Date().toISOString()
        }).eq("id", requestId).select("id,auto_delivery_due_at,order_stage").single();
        if (update.error) throw new Error("INTERNAL_ERROR");
        await audit(db, requestId, user.id, "auto_delivery_toggled", current.data.order_stage, update.data.order_stage, { enabled, due_at: update.data.auto_delivery_due_at });
        return reply({ ok: true, ...update.data });
      }
      if (action === "admin_manual_deliver") {
        if (!contactWindowOpen()) throw new Error("CONTACT_WINDOW_CLOSED");
        const delivered = await orderCode(db, requestId, user.id, false);
        return reply({ ok: true, activation_code: delivered.code, activation_code_ref: delivered.activation_code_ref });
      }
      if (action === "admin_random_select") {
        if (!contactWindowOpen()) throw new Error("CONTACT_WINDOW_CLOSED");
        const weekStart = String(body.weekStart || "");
        if (!/^\d{4}-\d{2}-\d{2}$/.test(weekStart)) throw new Error("WEEK_NOT_FOUND");
        const result = await db.rpc("subscription_order_random_select", { p_week_start: weekStart, p_admin_user_id: user.id });
        if (result.error) throw new Error(result.error.message.split(":")[0].trim());
        return reply(result.data);
      }
      if (action === "admin_create_and_inventory") {
        const planId = String(body.planId || "");
        const productIds = Array.isArray(body.productIds) ? [...new Set(body.productIds.map((x: unknown) => String(x)))] : [];
        const isCommunity = COMMUNITY_PLAN_IDS.has(planId);
        if (isCommunity) {
          if (productIds.length !== 0) throw new Error("CODE_PLAN_MISMATCH");
          const plan = await db.from("community_subscription_plans").select("id").eq("id", planId).eq("active", true).maybeSingle();
          if (plan.error || !plan.data) throw new Error("PLAN_UNAVAILABLE");
          const code = generateActivationCode();
          const codeHash = await sha256(code.toUpperCase());
          const created = await db.from("community_plan_codes").insert({ plan_id: planId, code_hash: codeHash, active: true }).select("id").single();
          if (created.error || !created.data) throw new Error(created.error?.code === "23505" ? "CODE_ALREADY_INVENTORIED" : "INTERNAL_ERROR");
          try {
            const encrypted = await encryptCode(code);
            const saved = await db.from("community_plan_code_vault").insert({
              community_plan_code_id: String(created.data.id), ciphertext: encrypted.ciphertext,
              iv: encrypted.iv, created_by: user.id
            });
            if (saved.error) throw new Error("INTERNAL_ERROR");
          } catch (error) {
            await db.from("community_plan_codes").update({ active: false }).eq("id", created.data.id);
            throw error;
          }
          return reply({ ok: true, code, plan_id: planId, community_plan_code_ref: String(created.data.id) });
        }
        if (!PAID_PLANS.has(planId) || productIds.length < 1 || productIds.length > 7) throw new Error("CODE_PLAN_MISMATCH");
        const validProducts = await db.from("products").select("id").in("id", productIds).eq("active", true);
        if (validProducts.error || (validProducts.data || []).length !== productIds.length) throw new Error("PRODUCT_UNAVAILABLE");
        const code = generateActivationCode();
        const codeHash = await sha256(code);
        const created = await db.from("activation_codes").insert({ code_hash: codeHash, plan_id: planId, product_ids: productIds, max_uses: 1, active: true, order_reserved: false }).select("id").single();
        if (created.error || !created.data) throw new Error("INTERNAL_ERROR");
        try {
          const encrypted = await encryptCode(code);
          const saved = await db.from("subscription_code_vault").insert({ activation_code_ref: String(created.data.id), ciphertext: encrypted.ciphertext, iv: encrypted.iv, created_by: user.id });
          if (saved.error) throw new Error("INTERNAL_ERROR");
        } catch (error) {
          await db.from("activation_codes").update({ active: false }).eq("id", created.data.id);
          throw error;
        }
        return reply({ ok: true, code, plan_id: planId, activation_code_ref: String(created.data.id) });
      }
      if (action === "admin_vault_existing") {
        const rows = await db.from("activation_codes")
          .select("id,code,code_hash,plan_id,product_ids,active,uses,max_uses,expires_at")
          .not("code", "is", null);
        if (rows.error) throw new Error("INTERNAL_ERROR");
        let imported = 0, cleared = 0, skipped = 0;
        for (const row of rows.data || []) {
          const code = String(row.code || "").trim();
          if (!code) continue;
          if (["irt_7d","irt_14d"].includes(row.plan_id)) {
            const retired = await db.from("activation_codes").update({ code: null, active: false })
              .eq("id", row.id).eq("code", row.code);
            if (retired.error) throw new Error("INTERNAL_ERROR");
            cleared++;
            continue;
          }
          if (!PAID_PLANS.has(row.plan_id)) {
            skipped++;
            continue;
          }
          const consumed = Number(row.uses || 0) >= Number(row.max_uses || 1);
          const expired = row.expires_at && new Date(row.expires_at).getTime() <= Date.now();
          if (row.active !== true || consumed || expired) {
            const cleaned = await db.from("activation_codes").update({ code: null }).eq("id", row.id).eq("code", row.code);
            if (cleaned.error) throw new Error("INTERNAL_ERROR");
            cleared++;
            continue;
          }
          if (Number(row.uses) !== 0 || Number(row.max_uses) !== 1) {
            skipped++;
            continue;
          }
          if (await sha256(code) !== row.code_hash) {
            skipped++;
            continue;
          }
          const existing = await db.from("subscription_code_vault").select("activation_code_ref")
            .eq("activation_code_ref", String(row.id)).maybeSingle();
          if (existing.error) throw new Error("INTERNAL_ERROR");
          if (!existing.data) {
            const encrypted = await encryptCode(code);
            const saved = await db.from("subscription_code_vault").insert({
              activation_code_ref: String(row.id), ciphertext: encrypted.ciphertext,
              iv: encrypted.iv, created_by: user.id
            });
            if (saved.error) throw new Error("INTERNAL_ERROR");
            imported++;
          }
          const clearedRow = await db.from("activation_codes").update({ code: null })
            .eq("id", row.id).eq("code", row.code);
          if (clearedRow.error) throw new Error("INTERNAL_ERROR");
          cleared++;
        }
        return reply({ ok: true, imported, cleared_plaintext_rows: cleared, skipped });
      }
      if (action === "admin_inventory_add") {
        const code = String(body.code || "").trim();
        const planId = String(body.planId || "");
        const productIds = Array.isArray(body.productIds) ? [...new Set(body.productIds.map((x: unknown) => String(x)))] : [];
        const isCommunity = COMMUNITY_PLAN_IDS.has(planId);
        if (isCommunity) {
          const normalizedCode = code.toUpperCase();
          if (productIds.length !== 0 || normalizedCode.length < 8 || normalizedCode.length > 80) throw new Error("CODE_PLAN_MISMATCH");
          const plan = await db.from("community_subscription_plans").select("id").eq("id", planId).eq("active", true).maybeSingle();
          if (plan.error || !plan.data) throw new Error("PLAN_UNAVAILABLE");
          const hash = await sha256(normalizedCode);
          const existing = await db.from("community_plan_codes")
            .select("id,plan_id,active,redeemed_at,expires_at").eq("code_hash", hash).maybeSingle();
          if (existing.error) throw new Error("INTERNAL_ERROR");
          let codeRef: string;
          let createdNew = false;
          if (existing.data) {
            if (existing.data.plan_id !== planId) throw new Error("CODE_PLAN_MISMATCH");
            if (existing.data.active !== true || existing.data.redeemed_at || (existing.data.expires_at && new Date(existing.data.expires_at).getTime() <= Date.now())) {
              throw new Error("CODE_NOT_FOUND_OR_INACTIVE");
            }
            const vaulted = await db.from("community_plan_code_vault").select("community_plan_code_id")
              .eq("community_plan_code_id", String(existing.data.id)).maybeSingle();
            if (vaulted.error) throw new Error("INTERNAL_ERROR");
            if (vaulted.data) throw new Error("CODE_ALREADY_INVENTORIED");
            codeRef = String(existing.data.id);
          } else {
            const created = await db.from("community_plan_codes").insert({ plan_id: planId, code_hash: hash, active: true }).select("id").single();
            if (created.error || !created.data) throw new Error(created.error?.code === "23505" ? "CODE_ALREADY_INVENTORIED" : "INTERNAL_ERROR");
            codeRef = String(created.data.id);
            createdNew = true;
          }
          try {
            const encrypted = await encryptCode(normalizedCode);
            const saved = await db.from("community_plan_code_vault").insert({
              community_plan_code_id: codeRef, ciphertext: encrypted.ciphertext,
              iv: encrypted.iv, created_by: user.id
            });
            if (saved.error) throw new Error(saved.error.code === "23505" ? "CODE_ALREADY_INVENTORIED" : "INTERNAL_ERROR");
          } catch (error) {
            if (createdNew) await db.from("community_plan_codes").update({ active: false }).eq("id", codeRef);
            throw error;
          }
          return reply({ ok: true, plan_id: planId, community_plan_code_ref: codeRef });
        }
        if (!PAID_PLANS.has(planId) || !code || code.length < 8 || code.length > 100 || !productIds.length) throw new Error("CODE_PLAN_MISMATCH");
        const hash = await sha256(code);
        const found = await db.from("activation_codes").select("id,plan_id,product_ids,active,uses,max_uses")
          .eq("code_hash", hash).maybeSingle();
        if (found.error || !found.data || !found.data.active || found.data.uses !== 0 || found.data.max_uses !== 1) throw new Error("CODE_NOT_FOUND_OR_INACTIVE");
        const codeProducts = [...new Set(found.data.product_ids || [])].sort();
        const requestedProducts = [...new Set(productIds)].sort();
        if (found.data.plan_id !== planId || JSON.stringify(codeProducts) !== JSON.stringify(requestedProducts)) throw new Error("CODE_PLAN_MISMATCH");
        const encrypted = await encryptCode(code);
        const saved = await db.from("subscription_code_vault").insert({
          activation_code_ref: String(found.data.id), ciphertext: encrypted.ciphertext, iv: encrypted.iv, created_by: user.id
        });
        if (saved.error) throw new Error(saved.error.code === "23505" ? "CODE_ALREADY_INVENTORIED" : "INTERNAL_ERROR");
        return reply({ ok: true, plan_id: planId, activation_code_ref: String(found.data.id) });
      }
      if (action === "admin_block_ip") {
        const current = await db.from("subscription_requests").select("ip_hash").eq("id", requestId).maybeSingle();
        if (current.error || !current.data?.ip_hash) throw new Error("ORDER_NOT_FOUND");
        const saved = await db.from("subscription_ip_denylist").upsert({
          ip_hash: current.data.ip_hash, reason: String(body.reason || "Admin block").slice(0, 300), created_by: user.id, active: true
        }, { onConflict: "ip_hash" });
        if (saved.error) throw new Error("INTERNAL_ERROR");
        await audit(db, requestId, user.id, "ip_blocked", null, null);
        return reply({ ok: true });
      }
      throw new Error("REQUEST_NOT_ALLOWED");
    }

    throw new Error("REQUEST_NOT_ALLOWED");
  } catch (error) {
    const code = safeError(error);
    const status = code === "AUTH_REQUIRED" ? 401
      : code === "ADMIN_UNAUTHORIZED" || code === "IP_BLOCKED" || code === "IRAN_IP_REQUIRED" ? 403
      : code === "RATE_LIMITED" ? 429
      : code === "FEEDBACK_ALREADY_SUBMITTED" ? 409
      : code === "REQUEST_TOO_LARGE" ? 413
      : code === "RATE_LIMIT_UNAVAILABLE" || code === "INTERNAL_ERROR" ? 503
      : code === "CONTACT_WINDOW_CLOSED" ? 423
      : code === "NO_MATCHING_CODE_STOCK" ? 409 : 400;
    console.error("Subscription order action failed:", action, code);
    return reply({ ok: false, error: code }, status);
  }
});
