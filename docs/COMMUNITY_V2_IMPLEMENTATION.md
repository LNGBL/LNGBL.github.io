# LangBlue Community v2 — implementation and security plan

## Community policy

The current agreement protects lawful expression, including controversial and political opinions. Moderation is limited to explicit red flags such as threats, targeted harassment, doxxing, impersonation, fraud, spam, illegal exploitation and harm to minors. The agreement version is 2026-12-11; existing users must accept the updated agreement before publishing again. Adult-only content remains disabled until a suitable age-verification and safeguarding workflow is independently reviewed.

## Implemented in this development branch

- Database foundations for post views, reposts, private bookmarks, comments, polls, normalized hashtags, profile media metadata, temporary post-media metadata, reactions, community subscriptions and birthday reward claims.
- Private Storage bucket schema, profile image/GIF upload and removal UI, temporary post-image slideshow upload, signed media URLs and a scheduled cleanup Edge Function/workflow.
- Free-tier limits: 100 saved posts and 1,200 words per post. Active community subscription raises the limits to 10,000 saved posts and 5,000 words per post.
- PX activation values are represented only by SHA-256 hashes in the database. Plaintext activation values are not committed to Git.
- Community plans: 3 months / 450,000 IRR; 6 months / 650,000 IRR; 12 months / 1,320,000 IRR.
- Profile registration captures teacher/learner status, language and CEFR level.
- Public/private profile controls enforced by RLS; private profiles hide profile details, follow edges and profile media from other members.
- Public profile activity tabs: posts, reposts and comments.
- Post actions: view counts, bookmarks, reposts, comments, link field, polls, hashtags and generic reaction keys.
- Explore ranking uses recency, followed accounts, language/level similarity, likes, bookmarks and repost history.
- Profile follower/following lists are capped to ten visible entries in the current UI.
- Gold badges are platform-controlled; the migration assigns them to existing accounts named `langblue` and `power`.
- Blue-badge threshold is configurable: the eligibility threshold is 100,000 followers from the first award; the platform settings keep the threshold server-controlled.
- Birthday greeting and a two-claim-per-24-hour token reward are implemented at database level.
- Server-measured community activity can trigger a five-hour interaction break after five hours of active use. This pauses community interactions; it does not block access to learning, account, or safety information.
- Evening eye-comfort styling activates locally after 19:00.
- The proprietary license now describes private ownership, industrial continuity, productive work, contractual autonomy and commercial sustainability.

## Important deployment requirements still outstanding

This branch is not production-ready until the migrations have been reviewed and applied to a Supabase preview database, the browser code has passed CI, and the remaining media/age-verification work is completed.

1. **Supabase migrations:** the new SQL migrations are committed to this branch only. They have not been applied to the live project.
2. **Media storage:** bucket, upload/slideshow UI and cleanup worker are included in this branch. Before activation, apply the storage migration, deploy `community-media-cleanup`, set `SUPABASE_SERVICE_ROLE_KEY` and `COMMUNITY_MEDIA_CLEANUP_SECRET` as Edge Function secrets, and configure the GitHub Actions repository variable `SUPABASE_URL` plus secret `COMMUNITY_MEDIA_CLEANUP_SECRET`. The workflow deliberately skips cleanup until these are configured.
3. **Age verification:** adult-only content is denied unless a server-controlled profile is marked `adult_verified`. No user-facing age-verification provider has been connected; until one is, adult-only content must remain unavailable. Do not treat a self-declared age or a browser flag as verification.
4. **End-to-end encryption:** public posts cannot simultaneously be opaque to the server and fully available to server-side moderation, hashtag search and personalized ranking. Public posts therefore require transport encryption and server-side access controls. E2E encryption should be designed for private messages or private drafts, which are not part of the current community MVP.
5. **Fourteen-layer security model:** the requested seven centralized, seven distributed and four parallel controls are a target architecture, not a claim that fourteen independent controls are already deployed. Each control needs a threat model, implementation evidence and security testing.
6. **Sticker artwork:** the app uses generic reaction symbols only. Character, film, television and music sticker packs must be supplied with appropriate licenses or replaced with original artwork; copyrighted sticker images are not copied into the repository.
7. **PX administration:** the subscription redemption RPC is present. An administrator-only code-generation workflow and secure secret management still need to be connected before real activation codes are issued.
8. **Blue badge verification:** follower-count automation is implemented, but manual identity review, anti-fraud checks and appeal/revocation procedures still need an admin workflow.

## Security model to implement and verify

### Seven centralized controls

1. Supabase Auth session validation and secure recovery.
2. Row Level Security on every community table.
3. Privileged actions restricted to server-side RPCs or Edge Functions.
4. Role separation for users, moderators and administrators.
5. Server-side rate limits and anti-abuse controls.
6. Audit events for moderation, verification, subscriptions and privileged changes.
7. Central secret management, dependency review and release controls.

### Seven distributed controls

1. Per-user ownership checks on posts, bookmarks, comments and media.
2. Per-object access checks for private Storage objects.
3. Short-lived signed media URLs.
4. Per-user and per-device session revocation.
5. Separate keys and access scopes for separate data classes.
6. Data minimization and retention limits for metadata.
7. Key rotation and encrypted backups with tested restoration.

### Four parallel controls

1. TLS for all network traffic.
2. Encryption at rest for database and object storage.
3. Independent monitoring and anomaly alerts.
4. Backup integrity checks and incident-response exercises.

These controls overlap by design; the count is an architecture checklist, not a cryptographic guarantee.

## Wellbeing and privacy notes

- Birthday storage uses month/day only; do not collect a full date of birth unless a lawful, necessary age-verification provider requires it.
- The age-verification status is private and cannot be set by ordinary profile updates.
- Public profiles expose only an allow-list of profile fields.
- The current five-hour rest control is intended to pause community engagement actions, not to lock users out of learning resources or essential account controls.
- Temporary-media expiry metadata is not proof that the underlying Storage object has been deleted. The cleanup worker must delete the actual object and verify completion.
