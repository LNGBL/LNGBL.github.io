# LangBlue Community Agreement — v1.0 draft

**Primary interface language:** English  
**Permitted conversation languages:** English, Persian (فارسی) and Uzbek (Oʻzbekcha)

## Purpose

LangBlue is a conversation-first community for language, culture, learning, hobbies and everyday life. It is not a venue for political campaigning, political advocacy or political debate.

## Political-content boundary

Disallowed content includes:
- Persuasion or campaigning for or against political parties, candidates, office-holders, governments or political movements.
- Political slogans, recruitment, propaganda or calls to political action.
- Arguments whose central purpose is political debate or political persuasion.

Allowed context includes:
- Neutral language-learning examples that contain political vocabulary without advocating a political position.
- Historical, linguistic or cultural explanations that are factual, non-promotional and not framed as current political persuasion.
- Moderation appeals and discussion of how LangBlue's own rules work.

Moderators must evaluate meaning and context, not isolated keywords. Political words alone do not prove a violation.

## Reporting and enforcement

1. Any member may report content and choose a reason.
2. Reports enter a private moderation queue. A report, report count, or coordinated reporting campaign does not by itself remove content or deduct tokens.
3. A trained moderator or validated moderation workflow reviews the content and context.
4. If a violation is confirmed, the content is removed and the author receives a clear notice.
5. A five-token debit may be applied only after a confirmed violation, through an idempotent server-side ledger transaction.
6. If the member repeats substantially the same confirmed violation, the new submission may be blocked or held for review. Similarity detection is a signal, not the sole basis for punishment.
7. Members can appeal. If an action is overturned, restore tokens with a compensating ledger entry; never edit or erase the original ledger event.
8. If the balance is below five tokens, do not create an unapproved negative balance. The product owner must decide whether to cap at zero or defer the debit before launch.

## General conduct

- No harassment, threats, hate, impersonation, spam, doxxing or sharing another person's private information.
- Respect blocks and message-request boundaries.
- Direct messages and voice rooms are not available in the first public MVP. If introduced later, they must pass a separate privacy, age-appropriateness and moderation review.
- Do not use external contact details to move conversations off-platform or bypass moderation.
- Members should not post personal contact details or exact location.

## Acceptance and policy versioning

- Display the full agreement in English and Persian before account activation.
- Store acceptance server-side with user ID, policy version, timestamp and locale.
- Require acceptance of the current version before posting, messaging or joining voice rooms.
- A client-side checkbox or browser storage is not proof of acceptance.
- Publish a new version and request renewed acceptance when material rules change.

## Transparency

Every enforcement notice should identify the rule, the content affected, the action taken, the token amount if any, and how to appeal. Moderation records must be private and access-controlled.
