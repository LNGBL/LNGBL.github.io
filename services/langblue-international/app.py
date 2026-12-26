import hashlib
import hmac
import os
import secrets
import time
from datetime import datetime, timezone
from math import ceil
from typing import Any

import httpx
from fastapi import FastAPI, Header, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

APP = FastAPI(title="LangBlue International")
SITE_ORIGIN = os.getenv("SITE_ORIGIN", "https://lngbl.github.io")
APP.add_middleware(
    CORSMiddleware,
    allow_origins=[SITE_ORIGIN],
    allow_credentials=False,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type", "X-Telegram-Bot-Api-Secret-Token", "X-LangBlue-Admin-Secret"],
)
SUPABASE_URL = os.environ["SUPABASE_URL"].rstrip("/")
SUPABASE_KEY = os.environ["SUPABASE_SERVICE_ROLE_KEY"]
BOT_TOKEN = os.environ["langBlueIntelP_token"]
WEBHOOK_SECRET = os.environ["TELEGRAM_WEBHOOK_SECRET"]
ADMIN_SECRET = os.environ["LANGBLUE_ADMIN_SECRET"]
BOT_USERNAME = os.getenv("TELEGRAM_BOT_USERNAME", "LangBlueintelP_bot")
IPINFO_TOKEN = os.getenv("IPINFO_TOKEN", "")
IPQS_KEY = os.getenv("IPQS_API_KEY", "")
PUBLIC_BASE_URL = os.environ["PUBLIC_BASE_URL"].rstrip("/")

PLANS = {"21d": (21, 6), "3m": (90, 10), "6m": (180, 17), "12m": (365, 67)}
TIER_1 = {"GB", "US", "CA", "UA", "HU", "UZ", "TJ", "FR", "BE", "SE", "FI", "IS"}
TIER_2 = {"MC", "PR", "KR", "SG"}
TIER_3 = {"SA", "IQ", "YE", "MA", "DZ", "LB", "SY"}
BLOCKED = {"IR", "CU", "KP", "NI", "SO", "SD", "EH"}
RATE = {1: 1, 2: 4, 3: 7, 4: 10}

class CheckoutRequest(BaseModel):
    plan_id: str = Field(pattern=r"^(21d|3m|6m|12m)$")

class ContactRequest(BaseModel):
    phone_number: str
    user_id: int

async def sb(method: str, path: str, *, params=None, body=None, headers=None):
    base = {"apikey": SUPABASE_KEY, "Authorization": f"Bearer {SUPABASE_KEY}"}
    if headers:
        base.update(headers)
    async with httpx.AsyncClient(timeout=20) as client:
        response = await client.request(method, f"{SUPABASE_URL}/rest/v1/{path}", params=params, json=body, headers=base)
    if response.status_code >= 400:
        raise HTTPException(502, "Database operation failed")
    return response.json() if response.content else None

async def telegram(method: str, payload: dict[str, Any]):
    async with httpx.AsyncClient(timeout=25) as client:
        r = await client.post(f"https://api.telegram.org/bot{BOT_TOKEN}/{method}", json=payload)
    data = r.json()
    if not data.get("ok"):
        raise HTTPException(502, "Telegram API request failed")
    return data["result"]

async def current_user(authorization: str | None):
    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(401, "Sign in to your LangBlue account first")
    token = authorization.split(" ", 1)[1]
    async with httpx.AsyncClient(timeout=15) as client:
        r = await client.get(f"{SUPABASE_URL}/auth/v1/user", headers={"apikey": SUPABASE_KEY, "Authorization": f"Bearer {token}"})
    if r.status_code != 200:
        raise HTTPException(401, "Invalid or expired LangBlue session")
    return r.json()

def client_ip(request: Request) -> str:
    # Trust forwarded IP headers only when your hosting proxy is configured to overwrite them.
    # Set TRUST_PROXY=true only behind a trusted reverse proxy.
    if os.getenv("TRUST_PROXY", "false").lower() == "true":
        forwarded = request.headers.get("x-forwarded-for", "").split(",")[0].strip()
        if forwarded:
            return forwarded
    return request.client.host if request.client else ""

async def inspect_ip(ip: str) -> dict[str, Any]:
    if not ip:
        raise HTTPException(403, "Unable to verify your network")
    country = None
    risk = 0
    flags: list[str] = []
    async with httpx.AsyncClient(timeout=12) as client:
        if IPINFO_TOKEN:
            r = await client.get(f"https://ipinfo.io/{ip}/json", params={"token": IPINFO_TOKEN})
            if r.status_code == 200:
                d = r.json()
                country = d.get("country")
                privacy = d.get("privacy") or {}
                if privacy.get("vpn"): risk += 50; flags.append("vpn")
                if privacy.get("proxy"): risk += 50; flags.append("proxy")
                if privacy.get("tor"): risk += 80; flags.append("tor")
                if privacy.get("hosting"): risk += 25; flags.append("hosting")
        else:
            r = await client.get(f"https://ipapi.co/{ip}/json/")
            if r.status_code == 200:
                country = r.json().get("country")
    if not country:
        raise HTTPException(403, "Country verification unavailable")
    if IPQS_KEY:
        async with httpx.AsyncClient(timeout=15) as client:
            q = await client.get(f"https://ipqualityscore.com/api/json/ip/{IPQS_KEY}/{ip}")
            if q.status_code == 200:
                d = q.json()
                if d.get("vpn"): risk += 50; flags.append("vpn")
                if d.get("proxy"): risk += 50; flags.append("proxy")
                if d.get("tor"): risk += 80; flags.append("tor")
                if d.get("recent_abuse"): risk += 30; flags.append("abuse")
    return {"country": country, "risk_score": min(risk, 100), "risk_flags": sorted(set(flags))}

def tier_for(country: str) -> tuple[int, int]:
    if country in TIER_1: return 1, 1
    if country in TIER_2: return 2, 4
    if country in TIER_3: return 3, 7
    return 4, 10

def final_price(base: int, percent: int) -> int:
    return ceil(base * (100 + percent) / 100)

def token_hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()

@APP.get("/health")
async def health():
    return {"ok": True, "service": "langblue-international"}

@APP.post("/api/checkout")
async def create_checkout(payload: CheckoutRequest, request: Request, authorization: str | None = Header(default=None)):
    user = await current_user(authorization)
    ip = client_ip(request)
    now_iso = datetime.now(timezone.utc).isoformat()
    open_orders = await sb("GET", "langblue_international_orders", params={
        "select": "id", "user_id": f"eq.{user['id']}", "status": "eq.pending",
        "expires_at": f"gt.{now_iso}", "limit": "1"
    })
    if open_orders:
        raise HTTPException(409, "You already have an active international checkout. Finish it in Telegram or wait for it to expire.")
    geo = await inspect_ip(ip)
    country = geo["country"]
    if country in BLOCKED:
        raise HTTPException(403, "Purchases are unavailable from this location")
    if geo["risk_score"] >= 80:
        raise HTTPException(403, "This network requires additional verification")
    tier, percent = tier_for(country)
    days, base = PLANS[payload.plan_id]
    amount = final_price(base, percent)
    order_id = secrets.token_urlsafe(18)
    start_token = secrets.token_urlsafe(24)
    row = {
        "id": order_id, "user_id": user["id"], "plan_id": payload.plan_id,
        "duration_days": days, "base_stars": base, "markup_percent": percent,
        "final_stars": amount, "country_code": country, "tier": tier,
        "ip_risk_score": geo["risk_score"], "ip_risk_flags": geo["risk_flags"],
        "start_token_hash": token_hash(start_token), "status": "pending",
        "created_at": datetime.now(timezone.utc).isoformat()
    }
    await sb("POST", "langblue_international_orders", params={"select": "id"}, body=row, headers={"Prefer": "return=minimal"})
    return {"order_id": order_id, "telegram_url": f"https://t.me/{BOT_USERNAME}?start={start_token}", "amount_stars": amount, "currency": "XTR"}

@APP.post("/telegram/webhook")
async def telegram_webhook(request: Request, x_telegram_bot_api_secret_token: str | None = Header(default=None)):
    if not x_telegram_bot_api_secret_token or not hmac.compare_digest(x_telegram_bot_api_secret_token, WEBHOOK_SECRET):
        raise HTTPException(401, "Unauthorized")
    update = await request.json()
    message = update.get("message") or {}
    chat_id = (message.get("chat") or {}).get("id")
    sender = message.get("from") or {}
    text = message.get("text", "")
    contact = message.get("contact") or {}
    if contact:
        # Only accept a contact explicitly shared for the sender's own Telegram account.
        if contact.get("user_id") != sender.get("id"):
            await telegram("sendMessage", {"chat_id": chat_id, "text": "Please share your own Telegram contact to continue."})
            return {"ok": True}
        phone = str(contact.get("phone_number", "")).replace(" ", "").replace("-", "")
        if phone.startswith("+98"):
            await telegram("sendMessage", {"chat_id": chat_id, "text": "This international service is unavailable for +98 phone numbers."})
            return {"ok": True}
        orders = await sb("GET", "langblue_international_orders", params={
            "select": "*", "telegram_user_id": f"eq.{sender.get('id')}",
            "status": "eq.pending", "expires_at": f"gt.{datetime.now(timezone.utc).isoformat()}",
            "limit": "2"
        })
        if len(orders) != 1:
            await telegram("sendMessage", {"chat_id": chat_id, "text": "No single active website checkout was found. Please restart from LangBlue."})
            return {"ok": True}
        order = orders[0]
        await sb("PATCH", "langblue_international_orders", params={
            "id": f"eq.{order['id']}", "status": "eq.pending",
            "telegram_user_id": f"eq.{sender.get('id')}"
        }, body={"phone_verified": True})
        await telegram("sendInvoice", {
            "chat_id": chat_id,
            "title": f"LangBlue {order['plan_id']} subscription",
            "description": f"{order['duration_days']} days of LangBlue access",
            "payload": f"lbi:{order['id']}",
            "provider_token": "",
            "currency": "XTR",
            "prices": [{"label": f"LangBlue {order['plan_id']}", "amount": order["final_stars"]}]
        })
        return {"ok": True}
    if text.startswith("/start "):
        start_token = text.split(maxsplit=1)[1].strip()
        rows = await sb("GET", "langblue_international_orders", params={"select": "*", "start_token_hash": f"eq.{token_hash(start_token)}", "status": "eq.pending", "limit": "1"})
        if not rows:
            await telegram("sendMessage", {"chat_id": chat_id, "text": "This checkout link is invalid or expired. Please start again from the LangBlue website."})
            return {"ok": True}
        order = rows[0]
        if order.get("expires_at") and datetime.fromisoformat(order["expires_at"].replace("Z","+00:00")) < datetime.now(timezone.utc):
            await telegram("sendMessage", {"chat_id": chat_id, "text": "This checkout link has expired. Please start again from the website."})
            return {"ok": True}
        claimed = await sb("PATCH", "langblue_international_orders", params={
            "id": f"eq.{order['id']}", "status": "eq.pending",
            "expires_at": f"gt.{datetime.now(timezone.utc).isoformat()}",
            "or": f"(telegram_user_id.is.null,telegram_user_id.eq.{sender['id']})"
        }, body={"telegram_user_id": sender["id"]}, headers={"Prefer": "return=representation"})
        if not claimed:
            await telegram("sendMessage", {"chat_id": chat_id, "text": "This checkout link has already been claimed. Please create a new checkout from LangBlue."})
            return {"ok": True}
        await telegram("sendMessage", {"chat_id": chat_id, "text": f"LangBlue International\nPlan: {order['plan_id']}\nPrice: {order['final_stars']} Stars\n\nShare your own Telegram contact to verify your number before payment.", "reply_markup": {"keyboard": [[{"text": "Share my phone number", "request_contact": True}]], "resize_keyboard": True, "one_time_keyboard": True}})
        return {"ok": True}
    if update.get("pre_checkout_query"):
        q = update["pre_checkout_query"]
        parts = (q.get("invoice_payload") or "").split(":")
        valid = False
        if len(parts) == 2 and parts[0] == "lbi":
            rows = await sb("GET", "langblue_international_orders", params={"select": "*", "id": f"eq.{parts[1]}", "status": "eq.pending", "telegram_user_id": f"eq.{q['from']['id']}", "limit": "1"})
            valid = bool(rows and rows[0]["final_stars"] == q["total_amount"] and q["currency"] == "XTR" and rows[0].get("phone_verified"))
        await telegram("answerPreCheckoutQuery", {"pre_checkout_query_id": q["id"], "ok": valid, "error_message": None if valid else "Order validation failed. Return to the website and try again."})
        return {"ok": True}
    payment = message.get("successful_payment")
    if payment:
        sp = payment
        parts = (sp.get("invoice_payload") or "").split(":")
        if len(parts) == 2 and parts[0] == "lbi" and sp.get("currency") == "XTR":
            rows = await sb("GET", "langblue_international_orders", params={"select": "*", "id": f"eq.{parts[1]}", "status": "in.(pending,paid)", "telegram_user_id": f"eq.{sender.get('id')}", "limit": "1"})
            if rows and rows[0]["final_stars"] == sp["total_amount"]:
                order_id = parts[1]
                charge_id = sp["telegram_payment_charge_id"]
                code_digest = hmac.new(
                    ADMIN_SECRET.encode(),
                    f"langblue-international:{order_id}:{charge_id}".encode(),
                    hashlib.sha256
                ).hexdigest()
                code = "LBI-" + code_digest[:40].upper()
                result = await sb("POST", "rpc/langblue_record_international_payment", body={
                    "p_order_id": order_id,
                    "p_telegram_user_id": sender["id"],
                    "p_currency": sp["currency"],
                    "p_total_amount": sp["total_amount"],
                    "p_charge_id": charge_id,
                    "p_code_hash": token_hash(code)
                })
                if result and result.get("ok"):
                    await telegram("sendMessage", {"chat_id": chat_id, "text": f"Payment confirmed. Your one-time activation code is:\n{code}\n\nReturn to LangBlue and enter this code to activate your subscription."})
                else:
                    await telegram("sendMessage", {"chat_id": chat_id, "text": "We could not confirm this payment against the checkout. Please contact LangBlue support with your Telegram payment receipt."})
        return {"ok": True}
    if text == "/help":
        await telegram("sendMessage", {"chat_id": chat_id, "text": "Start checkout from your signed-in LangBlue website account."})
    return {"ok": True}

@APP.post("/internal/verify-activation")
async def verify_activation(request: Request, x_langblue_admin_secret: str | None = Header(default=None)):
    if not x_langblue_admin_secret or not hmac.compare_digest(x_langblue_admin_secret, ADMIN_SECRET):
        raise HTTPException(401, "Unauthorized")
    body = await request.json()
    code = str(body.get("code", ""))
    account_id = str(body.get("account_id", ""))
    if not code or not account_id:
        raise HTTPException(400, "code and account_id are required")
    result = await sb("POST", "rpc/langblue_redeem_international_order", body={
        "p_account_id": account_id,
        "p_code_hash": token_hash(code)
    })
    if not result or not result.get("ok"):
        raise HTTPException(404, "Invalid, expired, or already-used activation code")
    return result

@APP.post("/internal/register-webhook")
async def register_webhook(x_langblue_admin_secret: str | None = Header(default=None)):
    if not x_langblue_admin_secret or not hmac.compare_digest(x_langblue_admin_secret, ADMIN_SECRET):
        raise HTTPException(401, "Unauthorized")
    result = await telegram("setWebhook", {
        "url": f"{PUBLIC_BASE_URL}/telegram/webhook",
        "secret_token": WEBHOOK_SECRET,
        "allowed_updates": ["message", "pre_checkout_query"],
        "drop_pending_updates": False
    })
    return {"ok": True, "telegram_result": result}
