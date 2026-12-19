# LangBlue subscription order workflow

## Implemented backend scope

- Paid plan allowlist: `irt_21d`, `irt_1m`, `irt_3m`, `irt_6m`, `irt_12m`.
- Legacy 7-day and 14-day paid plans and their unused activation codes are retired; trial plans remain separate.
- Orders use the existing `subscription_requests` table.
- Each Iran-local week starts on Saturday. The queue admits the first 50 eligible orders and waitlists the rest.
- An owner-authorized random selection can select at most 10 waitlisted orders once per week.
- Contact requests are only accepted Thursday 20:00–23:00 and Friday 18:00–24:00 in `Asia/Tehran`.
- Payment confirmation is admin-only. The 48-hour clock starts at the exact server-side payment confirmation timestamp.
- Activation codes must be one-use and match the selected plan and exact product set. The admin panel can import eligible pre-registered codes or generate a new code and save it directly into the encrypted vault.
- Code plaintext is stored only as AES-256-GCM ciphertext in `subscription_code_vault`.
- The admin panel has a one-time import action that verifies existing `activation_codes.code` values against their hashes, encrypts eligible one-use current-plan codes, then clears their plaintext database fields. Hash mismatches and unsupported stock are skipped for manual review.
- Code reservation is transactional and one-order-only. The existing redemption RPC now verifies that a reserved code belongs to the account redeeming it.
- Customer order actions are restricted to Iran by trusted `cf-ipcountry=IR` and `cf-connecting-ip` ingress headers; absent headers fail closed. IP hashes can be denylisted by an admin.

## Required secrets and deployment configuration

Set these Supabase Edge Function secrets before deploying the function:

- `LANGBLUE_CODE_VAULT_KEY`: exactly 64 hexadecimal characters (32 random bytes). Keep a secure backup; losing it makes stored inventory codes unrecoverable.
- `LANGBLUE_SUBSCRIPTION_WORKER_SECRET`: a long random secret used by the scheduled worker.
- `LANGBLUE_IP_HASH_KEY`: exactly 64 hexadecimal characters (32 random bytes), used as an HMAC key so raw customer IP addresses are never stored.

Add the same `LANGBLUE_SUBSCRIPTION_WORKER_SECRET` as a GitHub Actions repository secret. The worker workflow runs every five minutes and calls `process_due`. The Edge Function uses `verify_jwt=false` only because the worker has its own secret; every browser action still validates the user's Supabase access token and admin role where required.

Do not deploy the migration or function until the trusted ingress has been verified to overwrite `cf-ipcountry` and `cf-connecting-ip`. If those headers are absent or not trustworthy on the Supabase function endpoint, customer actions intentionally fail closed. Do not replace them with a country code or IP supplied by browser JavaScript.

## Existing direct-message integration blocker

The current `LNGBL/LNGBL.github.io` repository and connected Supabase project do not contain a direct-message/conversation schema or a direct-message UI. The `admin_contact_request` action therefore records the approved contact-request state only; it does not pretend to send a DM. Before enabling the purchase workflow end-to-end, connect this action to the actual messaging product or add an approved messaging integration.

## Frontend status

This PR includes a customer order page at `/subscription-orders.html` and an admin panel at `/admin-subscriptions.html`. The customer page supports plan selection, initial image upload, status checks, contact acceptance, payment receipt upload, and viewing an assigned code. The customer page polls the order endpoint so a code assigned by the worker appears automatically after the due time; this is account-portal delivery, not a DM. The admin panel supports queue review, one-time weekly random selection, contact-request state, quoting, payment confirmation, manual code assignment, secure import of existing codes, new code generation, and IP blocking. The contact-request state is not a real DM until the existing messaging system is identified and connected. No production migration or Edge Function deployment is performed by this PR.
