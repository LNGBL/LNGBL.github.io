# LangBlue International Python service

Independent Python API for website-originated Telegram Stars checkout. It does not modify the Iranian subscription workflow.

## Website connection

After deploying this service on an HTTPS host, set `window.LANGBLUE_INTERNATIONAL_API_BASE` in `site/international.html` to the service origin (no trailing slash). Set `SITE_ORIGIN=https://lngbl.github.io` on the Python service. The static page uses the existing Supabase session and calls the authenticated `langblue-international-activate` Edge Function; no service-role or admin secret is sent to the browser.

## Payment safety

Live Stars checkout is disabled by default. Keep `ENABLE_LIVE_STARS_PAYMENTS=false` during development and testing. Enabling live payments requires the responsible account owner/operator to complete Telegram, legal, tax, platform and payment compliance checks and configure service secrets outside the repository.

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
After deploying the Python service, call `POST /internal/register-webhook` once with the `X-LangBlue-Admin-Secret` header. Never put secrets in the webhook URL.

## Atomic database integration

Apply `supabase/migrations/202612260002_langblue_international_atomic.sql` after the initial orders migration. It adds service-role-only RPCs for idempotent XTR payment recording and atomic subscription activation.

The plans map to the existing catalog: `21d → irt_21d`, `3m → irt_3m`, `6m → irt_6m`, `12m → irt_12m`. Activation writes to the existing `public.subscriptions` table and grants the currently active LangBlue product IDs.

## Important integration notes
- Apply `supabase/migrations/202612260001_langblue_international.sql` before running.
- The website must call POST /api/checkout with the signed-in Supabase access token.
- The atomic redemption RPC uses the existing `public.subscriptions` entitlement table and `public.plans` catalog. The website calls LangBlue's existing authenticated `activate-code` Edge Function, which uses the central `redeem_activation_code` transaction. Never expose the internal admin secret in browser code.
- The Telegram contact check requires the user to share their own contact. Telegram does not expose a user's phone number automatically.
- VPN and proxy detection is probabilistic. Use provider results as risk signals, not proof of identity. Requests scoring 80 or higher are rejected; there is no manual-review queue in this version. Without IPINFO_TOKEN or IPQS_API_KEY, only country lookup is performed, so do not enable live checkout until a risk provider is configured.
- Country blocks are applied server-side. The three pricing groups and 10% default tier are configured in app.py.


## Tests
Run `python -m unittest discover -s tests -v` from this directory. The tests cover the country-tier mapping and Stars rounding rules.