# LangBlue Conversation Platform — Architecture

**Status:** Approved product direction; architecture baseline  
**Repository:** `LNGBL/LNGBL.github.io`  
**Implementation branch:** `rebuild/conversation-platform`  
**Production branch:** `main` (unchanged)

## 1. Product decision

LangBlue is being rebuilt as a conversation-first social platform. Grammar, Vocabulary, and language-learning modules are no longer part of the primary product experience. The public brand, domain, Supabase project, and existing account identities remain.

The rebuild is additive and staged. Do not drop legacy tables, subscriptions, user state, or files during the first release. Existing accounts should be migrated into the new profile experience without forcing account recreation.

## 2. Product surfaces

1. **Home / Random feed** — a discovery feed that samples public posts and threads. Randomization must be bounded by moderation state, language preference, freshness, and prior exposure so users do not repeatedly see the same content.
2. **Forum** — topic-based public rooms with threaded discussion.
3. **Threads** — short posts with replies, quoting, and clear thread context.
4. **Direct messages** — private one-to-one conversations only. A conversation has exactly two distinct participants. New message requests require acceptance before the inbox becomes an active conversation.
5. **Voice rooms** — moderated, scheduled or host-controlled rooms. Voice is not a default one-to-one contact channel.
6. **Profile** — unique username, non-sequential public ID, bio, avatar, safety controls, and token balance.
7. **Notifications** — replies, accepted message requests, mentions, and moderation notices.
8. **Moderation & safety** — block, report, mute, rate limits, age-appropriate access controls, and moderator review.

## 3. Identity and registration

- Keep `auth.users.id` as the private, immutable primary identity.
- Keep the existing `public.profiles` row and username as the account continuity anchor.
- Enforce usernames case-insensitively with a unique index on `lower(username)`.
- Add a public, non-sequential identifier (for example `LB-7K4M2Q`) with a database unique constraint. Never expose auth UUIDs in public routes or feeds.
- Profile display names may repeat; usernames and public IDs may not. This preserves readable display names without allowing account impersonation.
- A registration policy may allow at most three accounts per device/IP risk bucket, but IP is not a reliable person identifier. Do not store raw IP addresses or use invasive browser fingerprinting. Use short-lived keyed hashes, transparent rate limiting, shared-network exceptions, and an appeal path. The server—not browser JavaScript—must enforce limits.

## 4. Data model (new additive tables)

| Table | Purpose |
|---|---|
| `conversation_posts` | Public top-level posts and thread starters |
| `conversation_replies` | Replies in a thread |
| `forum_categories` | Public forum categories |
| `forum_memberships` | Optional membership / mute state |
| `dm_conversations` | A private conversation with exactly two participants |
| `dm_messages` | Messages scoped to a conversation |
| `dm_requests` | Pending / accepted / declined contact requests |
| `voice_rooms` | Room metadata, host, schedule, status, capacity |
| `voice_room_members` | Room membership and role |
| `conversation_blocks` | Block relationships |
| `conversation_reports` | Reports with private review status |
| `conversation_moderation_events` | Moderator action audit trail |
| `token_ledger` | Immutable token credits/debits and idempotency key |
| `signup_risk_events` | Short-retention keyed hashes for abuse/rate-limit enforcement |

All new tables must have RLS enabled. Public content is readable only when published and not removed. Writes are limited to the authenticated owner. DMs are readable only by the two participants. Reports and moderation events are never publicly readable. Token balances are derived from the ledger or maintained by a protected server-side transaction; clients cannot write balances.

## 5. Direct-message invariants

- A conversation has exactly two distinct user IDs.
- The authenticated sender must be one of those two participants.
- A message is visible only to those two participants.
- A third participant cannot be added to an existing DM.
- A new conversation starts as a request; messages from non-accepted contacts are rate-limited and kept in the request inbox.
- Blocking either participant prevents new messages and new requests.
- Realtime subscriptions must be filtered and protected by RLS; hiding a UI element is not access control.

## 6. Voice architecture and safety

Use WebRTC for media transport and Supabase Realtime only for room signaling/presence metadata. Do not store continuous audio recordings by default. Keep room capacity small, require a host/moderator, provide immediate mute/kick/report controls, and avoid exposing private contact details.

Because the existing project already has a guardian-consent foundation for voice-related workflows, preserve and review it before enabling voice. Voice access should be age-appropriate, require the applicable guardian consent where required, and use moderated rooms. Do not launch unrestricted random voice pairing or unsupervised adult/minor one-to-one voice sessions. Start with moderated group rooms; defer private voice calling until a separate safety review.

## 7. Token economy

- Use a numeric ledger that supports fractional amounts (for example `numeric(12,2)`) so 0.50 is represented exactly.
- Award decisions are server-side, idempotent, and auditable.
- A thread must meet a defined quality threshold before it can earn a reward; duplicate, self-reply, spam, deleted, or reported content must not earn automatically.
- Define whether 0.50 is awarded to the thread starter or shared among qualifying participants before production launch. Keep the reward amount configurable.
- Add per-user daily caps and a reversal entry rather than editing old ledger rows.

## 8. Safety, privacy, and moderation requirements

- Default profiles and public posts must not reveal email, phone, exact location, IP, auth UUID, or device identifiers.
- Provide block, report, mute, content deletion, account deletion, and appeal flows.
- Apply posting, reply, DM-request, and voice-room rate limits server-side.
- New accounts have conservative limits until they establish normal use.
- Do not use raw IP storage or persistent device fingerprinting. Risk signals are minimized, keyed, time-limited, and inaccessible to clients.
- Add age-appropriate safeguards, guardian consent where legally/policy required, and clear community rules before enabling voice or open DMs.
- Keep moderation audit logs private and restrict moderator actions to server-authorized roles.

## 9. Technical architecture

- **Frontend:** static HTML/CSS/ES modules on GitHub Pages; responsive desktop/mobile shell.
- **Authentication:** existing Supabase Auth and `langblue-auth` bridge.
- **Database:** existing Supabase Postgres with additive migrations and RLS.
- **Realtime:** Supabase Realtime for public thread updates, DM delivery, and room presence.
- **Voice:** WebRTC; a signaling layer and STUN/TURN configuration will be required. Do not assume Supabase Realtime alone transports audio.
- **Server authority:** Supabase Edge Functions / Postgres RPCs for registration limits, moderation actions, token awards, and other privileged operations.
- **Storage:** private buckets for any user media; strict type/size limits and moderation checks.

## 10. Migration and release sequence

### Phase 0 — Baseline and safety
- Keep `main` untouched.
- Inventory current auth, profile, RLS, storage, and guardian-consent rules.
- Add architecture documentation and tests on this feature branch.

### Phase 1 — Identity and public conversation
- Add public IDs and case-insensitive username enforcement after checking existing duplicates.
- Add posts, replies, categories, moderation reports, blocks, and server-side rate limits.
- Build the paper/industrial design system and public feed.

### Phase 2 — Direct messages
- Add two-participant conversations, message requests, private messages, and RLS tests.
- Verify that a third account cannot read, subscribe to, or send into a DM.

### Phase 3 — Voice rooms
- Launch moderated group rooms only after guardian-consent, host controls, room reporting, and TURN infrastructure are verified.
- Keep one-to-one voice disabled in the initial release.

### Phase 4 — Token ledger
- Add the 0.50 reward rule, eligibility checks, caps, idempotency, and reversal handling.
- Run in shadow mode before enabling credits.

### Phase 5 — Cutover
- Replace the landing page and navigation with the social product.
- Preserve old learning pages and data as archived/hidden legacy routes until the new product passes acceptance tests.
- Only then consider retiring obsolete UI code. Do not drop legacy database tables as part of the initial cutover.

## 11. Acceptance criteria

- Existing users can sign in with their existing accounts.
- Every user has one unique username and one unique public ID; auth UUIDs never appear publicly.
- Public feed content is visible only when published and not removed.
- DMs are strictly private to exactly two participants, including Realtime events.
- Blocks and reports work from feed, profile, DM, and voice-room surfaces.
- Signup limits cannot be bypassed by calling the frontend directly, and shared IPs have an appeal path.
- Token awards are fractional, server-authorized, idempotent, and auditable.
- Voice cannot launch without moderation controls and required guardian-consent checks.
- No production data is deleted during the first migration/cutover.
