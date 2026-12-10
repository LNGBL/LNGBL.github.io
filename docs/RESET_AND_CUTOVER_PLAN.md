# LangBlue 2.0 — Production Reset and Cutover Plan

**Status:** Approved in principle; production deletion is blocked until a verified off-site backup exists.  
**Production project:** `ocxeyponzzcvlrvwndji`  
**Code branch:** `rebuild/conversation-platform`  
**Production branch:** `main` (unchanged)

## 1. Non-negotiable safety gate

The owner approved a full reset after an encrypted emergency backup. The connected Supabase organization is currently on the Free plan. Supabase's current backup documentation says Free projects should regularly export data themselves; daily managed backups are available on Pro, Team, and Enterprise. Supabase database backups do not include Storage object bytes.

A Supabase development branch is **not** a production backup: current Supabase branching documentation says new branches are data-less by default. The project currently has no branches.

Therefore:
- Do not delete Auth users, public rows, Storage buckets/objects, or project settings yet.
- First create and verify an encrypted logical backup outside the production project.
- Separately preserve Storage object bytes (even though the current object count is zero) and export project configuration, Auth users, and any required Edge Function source/secrets inventory.
- Verify the backup can be read and that a restore rehearsal succeeds in an isolated project.
- Keep the backup under restricted adult-owner control and define a deletion/retention date. Do not commit it to GitHub or store it in the public repository.
- Only proceed when the backup has been verified and the owner explicitly confirms the final destructive execution step.

## 2. Current production inventory (read-only snapshot, 2026-12-10)

- Supabase organization plan: Free.
- Project status: ACTIVE_HEALTHY; PostgreSQL 17.6.
- Auth users: 11.
- `public.profiles`: 11 rows.
- `public.user_state`: 11 rows.
- Four private Storage buckets:
  - `android-releases`
  - `langblue-guardian-consent-audio`
  - `langblue-guardian-consent-reports`
  - `langblue-payment-receipts`
- `storage.objects`: 0 rows at the time of inspection.
- The database contains additional legacy learning, commerce, teacher-network, admin, guardian-consent and operational tables. Not every row is user-owned; a reviewed allowlist is required before deletion.
- Existing admin-related rows exist. Removing all Auth users will remove the current admin identity too. A new owner/admin must be provisioned securely after the reset.

These are a point-in-time inventory, not a guarantee that the counts remain unchanged.

## 3. Reset scope

After backup verification, remove:
- All Auth users and their sessions/identities.
- All user profiles, account state, learning progress, comments, posts, messages, reports, rewards, token balances, subscriptions, activation claims, account-linked teacher/guardian records, and account-linked audit data.
- All user-owned Storage object bytes and their metadata.
- All obsolete legacy learning content and business data explicitly approved for retirement.

Preserve:
- Supabase project and Postgres instance.
- Required extensions, schemas, security configuration and migration history.
- Only reviewed platform configuration and reference data required by LangBlue 2.0.
- The new social application source code and Git history.

Do not blindly truncate all `public` tables. Some tables hold platform reference content, system settings, security configuration, and migration state. Build an explicit reviewed deletion manifest from foreign keys and data ownership. Never modify Supabase-managed `auth`, `storage`, or `realtime` system schemas directly.

## 4. Execution order

1. Freeze registration, posting and writes; show a maintenance notice.
2. Take encrypted database export and separate Storage export; export Auth/config inventory securely.
3. Validate checksums, row counts and a restore rehearsal.
4. Capture final table, Auth and Storage counts.
5. Revoke active sessions / rotate relevant credentials as appropriate.
6. Delete user-owned Storage objects through supported Storage APIs, then remove user rows in FK-safe order.
7. Delete all Auth users using the supported Auth Admin API, not direct SQL against `auth.users`.
8. Remove approved legacy reference/business data and old buckets only after confirming they are no longer used.
9. Verify zero Auth users, zero user-owned records and zero Storage objects; verify preserved platform configuration and RLS.
10. Provision the new owner/admin account through a secure, private invitation flow; do not hardcode a password or service-role key.
11. Deploy the new policy and social schema, run RLS/security tests, and only then reopen signup.

## 5. Required post-reset verification

- Auth user count is zero before the new owner is provisioned.
- No old user UUIDs, emails, profile names or learning records remain in user-facing tables.
- Storage object count is zero, and obsolete buckets are removed only if approved.
- No legacy service or Edge Function still references deleted tables.
- No client bundle contains a service-role or secret key.
- RLS is enabled on all exposed application tables and policies pass tests.
- New admin access is verified before reopening public signup.
- Database backup and Storage backup are both independently verified.

## 6. Rollback

A rollback restores into a separate isolated project first. Never restore over production without a separate explicit decision. Database restore alone does not restore Storage object bytes. Keep the current production project available until the new environment passes its acceptance tests.
