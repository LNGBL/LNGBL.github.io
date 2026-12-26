# LangBlue messaging foundation

## Product boundary

The messaging workspace is a first-party LangBlue feature. It does not integrate LINE, Slack, Telegram, an AI provider, or any other third-party messaging API. It uses the project's existing Supabase Auth and Postgres foundation.

## First release

- One-to-one, text-only conversations.
- Public-profile member search; private profiles are not discoverable through the messaging search.
- New conversations are available only between mutual followers, reducing unsolicited contact.
- A first-contact request with one short introductory message (maximum 500 characters).
- The recipient explicitly accepts or declines before ordinary messaging is enabled.
- Conversation list, request inbox, archive state, read timestamp, local conversation filtering, and in-conversation text search.
- Blocking and private message reports.
- English, Persian, and Uzbek interface strings with RTL support for Persian.
- Database-enforced membership checks, block checks, request limits, message limits, and Row Level Security.

## Deliberate exclusions in this tranche

- No group chats, file uploads, voice/video calls, public message links, external integrations, or AI processing.
- No end-to-end encryption claim. This first-party database-backed release is not E2EE.
- No administrator impersonation or unrestricted staff access to private conversations.
- No automatic acceptance of message requests.

## Data model

- `community_direct_conversations`: canonical pair, requester, state and timestamps.
- `community_direct_messages`: text messages belonging to a conversation.
- `community_direct_conversation_state`: per-user read and archive preferences.
- `community_direct_message_reports`: private reports tied to a message.

The pair is canonicalized by UUID order. A partial unique index allows only one pending or accepted conversation per pair while retaining declined request history.

## Safety and abuse controls

- Eight new message requests per account per rolling 24-hour window.
- One introductory message of at most 500 characters before acceptance.
- Thirty messages per account per rolling five-minute window in accepted conversations.
- Existing block relationships prevent new conversations and message sends.
- Message bodies are rendered as text nodes, never interpreted as HTML.
- Message reports are visible to the reporting user and authorized moderators under RLS.

These are initial product limits and should be reviewed against real usage before production rollout.

## Deployment checklist

1. Review the migration in a Supabase preview database.
2. Apply the migration only after checking the full migration history and current production schema.
3. Run the repository's `npm test` suite and the Supabase database security/performance advisors.
4. Verify request acceptance, decline, blocking in both directions, archived state, read timestamps, rate limits, and RLS using two separate test accounts.
5. Confirm the new GitHub Pages route and service-worker cache behavior.
6. Do not describe the feature as production-ready until the migration is applied and the two-account security tests pass.
