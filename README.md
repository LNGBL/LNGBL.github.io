# LangBlue Community

LangBlue is a moderated English and Persian community for thoughtful conversation, writing, language, culture, learning and everyday life.

## Stack
- Static semantic HTML and responsive CSS served by GitHub Pages.
- Supabase Auth and Postgres with Row Level Security for accounts, profiles, posts, follow relationships, private Close Friends lists and moderation.
- Native browser APIs for writing helpers and accessible dialogs. Runtime dependencies are intentionally small; Supabase JS is the only required application library.

## Local checks
Run \`npm test\`.

## Authentication and recovery
The frontend uses Supabase Auth password recovery links. Configure the project's Auth URL allow-list to include \`https://lngbl.github.io/\` and set the Email OTP / recovery-link expiry in Supabase Auth settings. Supabase documents a maximum validity of 86,400 seconds (24 hours); its production checklist recommends 3,600 seconds or less. A 24-hour expiry is a convenience/security trade-off, not the strongest default.

Email ownership confirmation remains enabled because the email address is the account recovery channel. Do not send temporary passwords by email. Supabase Auth handles password hashing and verification; the application never stores raw passwords.

## Privacy and moderation
- New posts remain pending until moderator review.
- Keep private details out of public profiles.
- No direct messages or voice rooms in this MVP.
- Existing Supabase schemas, migration history, account records, guardian-consent controls and moderation safeguards are retained. Static learning pages and their frontend assets are not part of this deployment.
