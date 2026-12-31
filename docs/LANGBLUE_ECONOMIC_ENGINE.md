# LangBlue Economic Engine

This feature adds an isolated, disabled-by-default economic engine to the existing LangBlue Supabase project.

## Architecture
- Supabase Postgres is the source of truth for market selection, product prices, rules, Plan X events, and LN ledger entries.
- GitHub Pages remains a static frontend. It cannot execute Python server code.
- `economy/langblue_economy.py` is the deterministic Python calculation/reference module for simulations and tests. Production authorization and persistence belong in Supabase (Postgres/Edge Functions), never in browser code.
- Existing `plans`, `subscription_requests`, `subscriptions`, and `teacher_token_ledger` are not repurposed.

## Current safety defaults
- Markets A and B are independent; a user explicitly chooses a market. The choice locks after the first confirmed paid order.
- Price automation is disabled for both markets until configured.
- Popularity threshold defaults to 16 buyers; increases are 5% per evaluation.
- Low-sales threshold defaults to 3 buyers; reduction is capped at 8% per evaluation.
- The unresolved lifetime price cap remains NULL (not guessed).
- Plan X is Market B only, disabled by default, with only the two approved thresholds (1,500,000 and 2,500,000 Toman). No third cycle is invented.
- Plan X cannot apply until unit cost and minimum margin are configured. The fixed payable reset is 750,000 Toman.
- LN rewards are disabled until both the reward amount and Toman/LN policy are approved. LN is treated as an internal loyalty credit, not a tradable cryptocurrency or investment.
- Ledger rows use unique idempotency keys to prevent duplicate issuance.

## Apply safely
1. Review the migration in a staging/preview database.
2. Run `npm test` and Python tests with `python -m unittest discover -s economy/tests`.
3. Integrate confirmed order events server-side before enabling price automation.
4. Configure the pricing windows and margin floor before enabling any automatic action.
5. Do not deploy this migration to production or enable rewards/pricing until reviewed.

All amounts use integer Toman despite legacy `_irt` column suffixes in the existing project.
