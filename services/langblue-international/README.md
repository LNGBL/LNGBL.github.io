# LangBlue International Python service

Independent Python API for website-originated Telegram Stars checkout. It does not modify the Iranian subscription workflow.

## Environment
Copy .env.example to your host's secret environment. Never commit real values.

Required:
- SUPABASE_URL
- SUPABASE_SERVICE_ROLE_KEY
- langBlueIntelP_token
- TELEGRAM_WEBHOOK_SECRET
- LANGBLUE_ADMIN_SECRET
- PUBLIC_BASE_URL
- TELEGRAM_BOT_USERNAME

Optional risk providers:
- IPINFO_TOKEN (country + privacy signals)
- IPQS_API_KEY (VPN/proxy/Tor/abuse signals)

For production, use a trusted reverse proxy and set TRUST_PROXY=true only if it overwrites X-Forwarded-For. Otherwise the app uses the direct peer IP.

## Deploy
Python 3.11+, then `pip install -r requirements.txt`, run `uvicorn app:APP --host 0.0.0.0 --port 8000`.
Set Telegram webhook to `PUBLIC_BASE_URL/telegram/webhook` with TELEGRAM_WEBHOOK_SECRET as the webhook secret token.

## Important integration notes
- Apply `supabase/migrations/202612260001_langblue_international.sql` before running.
- The website must call POST /api/checkout with the signed-in Supabase access token.
- The website activation endpoint must call POST /internal/verify-activation using LANGBLUE_ADMIN_SECRET from a server-side environment only. Never expose this secret in browser JavaScript.
- Before production, replace the direct activation response with an atomic Postgres RPC that both redeems the code and activates the existing LangBlue entitlement in one transaction. This starter deliberately does not guess the existing entitlement schema.
- The Telegram contact check requires the user to share their own contact. Telegram does not expose a user's phone number automatically.
- VPN and proxy detection is probabilistic. Use provider results as risk signals, not proof of identity. High-risk networks are held for manual review.
- Country blocks are applied server-side. The three pricing groups and 10% default tier are configured in app.py.
