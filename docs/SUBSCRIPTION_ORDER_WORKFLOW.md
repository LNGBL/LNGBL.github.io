# LangBlue subscription order workflow

## Implemented backend scope

- Paid catalogue: daily (`irt_7d`, `irt_14d`, `irt_21d`, `irt_28d5h`), monthly (`irt_1m`, `irt_3m`, `irt_4m`, `irt_6m`, `irt_12m`), and annual (`irt_1y`, `irt_2y`, `irt_3y`) plans. Trial plans remain separate.
- Daily plan prices are based on the first successful payment for the same user and same plan: first payment is base price; every repeat payment until six calendar months after that first payment is 1.5× base; after that point every repeat payment is 4.5× base. The multiplier does not compound with repeat count. Monthly and annual plans always remain at base price.
- Only `payment_confirmed_at` records count as successful payments. Unpaid, cancelled-before-payment, and failed requests do not start or advance the pricing history.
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

Add the same `LANGBLUE_SUBSCRIPTION_WORKER_SECRET` as a GitHub Actions repository secret. The production scheduler is the Supabase Vault-backed cron job (job 11), which calls `process_due` once per minute after the membership-delivery migration and matching Edge Function are deployed. GitHub Actions is manual-dispatch only, so it cannot race the production scheduler during normal operation. The Edge Function uses `verify_jwt=false` only because the worker has its own secret; every browser action still validates the user's Supabase access token and admin role where required. Do not remove the existing database scheduler until the replacement worker has been verified.

Do not deploy the migration or function until the trusted ingress has been verified to overwrite `cf-ipcountry` and `cf-connecting-ip`. If those headers are absent or not trustworthy on the Supabase function endpoint, customer actions intentionally fail closed. Do not replace them with a country code or IP supplied by browser JavaScript.

## Existing direct-message integration blocker

The current `LNGBL/LNGBL.github.io` repository and connected Supabase project do not contain a direct-message/conversation schema or a direct-message UI. The `admin_contact_request` action therefore records the approved contact-request state only; it does not pretend to send a DM. Before enabling the purchase workflow end-to-end, connect this action to the actual messaging product or add an approved messaging integration.

## Frontend status

This PR includes a customer order page at `/subscription-orders.html` and an admin panel at `/admin-subscriptions.html`. The customer page supports plan selection, initial image upload, status checks, contact acceptance, payment receipt upload, and viewing an assigned code. The customer page polls the order endpoint so a code assigned by the worker appears automatically after the due time; this is account-portal delivery, not a DM. The admin panel supports queue review, one-time weekly random selection, contact-request state, quoting, payment confirmation, manual code assignment, secure import of existing codes, new code generation, and IP blocking. The contact-request state is not a real DM until the existing messaging system is identified and connected. No production migration or Edge Function deployment is performed by this PR.


## Membership code delivery release gate

The migration `202612240001_membership_code_auto_delivery.sql` is required before automatic membership-code delivery is live. It adds an order-bound, row-locked code reservation, verifies the decrypted code against the reserved inventory row, and writes the code to the order owner's private inbox before the order can become `delivered`. The Edge Function must be deployed from the matching repository source so `process_due` claims, decrypts and marks each membership code delivered. The database worker must never mark a membership order delivered by elapsed time alone.

Deployment order:
1. Verify the trusted ingress headers and the required Edge Function secrets listed above.
2. Apply the migration to a preview/staging database and run the membership-delivery tests.
3. Deploy the matching `langblue-subscription-orders` Edge Function with worker authentication enabled.
4. Apply the production migration so the Vault-backed cron points to that Edge Function.
5. Verify a test order end-to-end: inventory reservation, private inbox message, delivered timestamp, and idempotent retry.
6. Only then enable customer-facing automatic delivery. If stock is unavailable, the order must remain `delivery_blocked` and be visible to an administrator; it must never be reported as delivered.

The repository migration being present does not prove that production has applied it. Confirm the applied migration version and deployed Edge Function version independently before announcing the feature as active.


## Live production audit (2026-12-25)

The connected production project was inspected read-only. The migration `202612240001_membership_code_auto_delivery` is absent from the applied migration history, the deployed `langblue-subscription-orders` Edge Function is version 16 and does not contain the membership claim/delivery RPC calls, and cron job 11 still invokes `public.langblue_subscription_due_worker()` every minute. The live function currently advances due `community_membership_orders` to `delivered` based on the timer and writes an automatic-confirmation message, without verifying that a code was reserved or sent.

A read-only aggregate audit found one historical membership order in `delivered` state with no activation-code message in its private order thread; two other orders were `quoted` at audit time. This does not establish whether an administrator sent a code through an external channel, so the historical order must be reconciled with the administrator and customer before its state is changed. Do not silently rewrite old order records.

The Supabase security advisor also reports leaked-password protection disabled, 18 authenticated-callable `SECURITY DEFINER` RPCs, and `pg_net` installed in `public`. These require a separate security review: enable leaked-password protection in Auth settings, inspect each RPC's caller checks and intended grants before changing permissions, and do not relocate/drop `pg_net` blindly because the existing scheduler depends on it.
