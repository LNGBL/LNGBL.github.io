# LangBlue Community MVP — Operations

**Database:** Supabase project `ocxeyponzzcvlrvwndji`  
**Release branch:** `rebuild/conversation-platform`  
**Policy version:** `2026-12-10`

## Included in this MVP

- Supabase email/password sign-up and sign-in using the public publishable key only.
- Public profiles with unique case-insensitive usernames and non-sequential public IDs.
- English, Persian and Uzbek text posts, maximum 1,200 characters.
- New posts are created as `pending`; only a moderator can set `published`.
- Private user reports; duplicate reports from one account for one post are rejected.
- Member blocking; blocked authors are filtered from the blocker's feed by RLS.
- Database-side posting limits: at most 3 posts per 10 minutes and 15 per 24 hours.
- Policy acceptance stored against the authenticated account.
- Row Level Security enabled on every new community table.
- No DMs, voice rooms, token debits, public member directory search, or user-to-user media in this release.

## Production data safety

The database changes are additive. Existing LangBlue Auth users, profiles, learning data, subscriptions, activation codes, and Storage buckets were not deleted or rewritten. Do not execute the old reset plan as part of this release. A verified encrypted database backup and separate Storage backup remain prerequisites for any future destructive cutover.

## Moderator access

Moderation privileges are read from the signed JWT `app_metadata.role` claim, accepting only `admin` or `moderator`. Do not use user-editable `user_metadata` for authorization. Assign this claim only through a trusted Supabase administrative workflow; never expose a service-role or secret key in browser code, GitHub Pages, or this repository. Users without the moderator claim cannot read the moderation queue or approve posts.

Until a trusted moderator account is configured, new posts remain pending and are not public. Configure at least one moderator and test both approval and rejection before opening registration to the public.

## Email authentication

The frontend uses Supabase Auth email/password. If email confirmation is enabled, new members must verify their email before signing in and accepting the community agreement. Configure a production SMTP provider and review redirect URLs in Supabase Auth settings before public launch; the Free-tier default SMTP has sending limits and may not support custom templates for new projects.

## Security and moderation rules

- A post is publicly readable only after moderator approval.
- A member can read their own pending posts.
- Reports are visible only to the reporter and trusted moderators.
- A report or report count never automatically removes content or deducts tokens.
- Blocked authors are filtered by the database policy, not only hidden in the browser.
- Moderation actions must be proportionate, reviewable, and handled by a human.
- Never ask members to publish personal contact details, school information, exact location, passwords, or private images.
- Direct messages and voice rooms remain disabled in the MVP. Do not add unrestricted random contact or unsupervised one-to-one voice features as a shortcut.

## Verification before public release

1. Confirm the latest GitHub Actions run passes all tests.
2. Run Supabase security and performance advisors; resolve critical findings.
3. Test sign-up, email verification, sign-in, policy acceptance, profile creation, post submission, post approval/rejection, and report submission with separate test accounts.
4. Verify anon users cannot read pending posts, non-moderators cannot read reports or approve posts, and a user cannot read another user's pending posts.
5. Verify the moderation role is issued only from trusted `app_metadata`.
6. Confirm GitHub Pages deployment and the live `/social.html` route after merging to `main`.

A successful migration alone is not evidence that the site is ready for public launch.
