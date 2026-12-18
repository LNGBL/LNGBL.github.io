# LangBlue age-safe social discovery

## Age cohorts and access

The `community_profiles.discovery_age_band` field is server-controlled. It is never accepted from profile forms, Auth user metadata, or browser state.

- `under_17`: no peer-discovery or dating access.
- `17`: friendship discovery only, limited to other verified 17-year-olds.
- `18_plus`: friendship discovery among verified adults; adult dating is separately opt-in.
- `NULL`: unverified; discovery is unavailable.

The profile trigger preserves the verified age band against authenticated client updates. An age-assurance provider or authorized server-side process must set the band and the existing `age_gate_status` / `age_verified_at` fields together. For a verified 17-year-old, set `discovery_age_band='17'` and `age_gate_status='minor'`. For a verified adult, set `discovery_age_band='18_plus'` and `age_gate_status='adult_verified'`. Under-17 accounts use `under_17` and `minor`. Do not store or expose a full date of birth for this feature.

**Important:** existing implementation notes say no user-facing age-verification provider is connected. Therefore all new features fail closed until a trusted verification process is connected and writes these server-controlled values. Do not mark users verified based on self-declaration.

## Friendship discovery

The `community_friend_discovery_candidates` RPC returns only public profiles in the current user's verified cohort, ranks by shared interests and mutual follows, and excludes both directions of blocks. The 17-year-old cohort is isolated from adult accounts.

## Adult dating

The dating area is restricted to verified `18_plus` accounts and requires explicit opt-in. Both participants must have active opt-in profiles. Likes are private; a match is returned only after reciprocal likes. Disabling dating deletes the user's incoming and outgoing likes. Blocking either direction prevents discovery, likes, and matches.

The feature does not expose contact details or automatically open messaging. A separate messaging design should add its own consent, abuse-reporting, and block enforcement before launch.

## Operational checklist

1. Connect a reputable age-assurance provider or an authorized verification workflow.
2. Ensure verification results are written server-side only; never trust browser fields or `user_metadata`.
3. Test under-17, verified-17, unverified, and verified-18-plus accounts with separate test identities.
4. Verify RPC permissions, reciprocal-match behavior, block behavior, and opt-out deletion.
5. Apply this migration before deploying the updated frontend.


## Quiet, private entry point

The matching control is not advertised in public sidebars, feeds, or profiles. It appears only as a collapsed **Connection preferences** item inside signed-in account settings, and only after the server reports verified adult eligibility. The control is opt-in; its state and candidate list are private. The server-side age gate and reciprocal-interest checks remain mandatory regardless of UI visibility.
