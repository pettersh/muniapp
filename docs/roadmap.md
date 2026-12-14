# Roadmap

This is the order in which the first version of Muni (MVP) is built. Each feature is built with Spec Kit (ADR-017) and gets its own folder under `specs/`.

[requirements.md](requirements.md) decides what goes in each version (section 11). This document decides the order the MVP is built in, and tracks each feature's progress. The order can change as we learn: update this file when it does.

## How to use it

1. Pick the first feature that is not done.
2. Run `/speckit-specify` with the feature name and its requirement IDs from the table.
3. Take the feature's open questions (below) into `/speckit-clarify` before `/speckit-plan`.
4. Fill in the Spec column with the folder Spec Kit created, and update the status as the work goes on: Not started, Specified, Planned, In progress, Done.

## MVP features

The MVP contains all Must requirements. Each one belongs to exactly one feature below, or to the requirements that apply to every feature.

| No. | Feature | Must requirements | Spec | Status |
| --- | --- | --- | --- | --- |
| 1 | Deployable skeleton | OS-02, OS-04, OS-05, OS-08, HO-01 to HO-03, HO-05 to HO-10, NF-10, NF-12, NF-20, PWA-04, OB-01, OB-04, OB-06, OB-09 | [001-deployable-skeleton](../specs/001-deployable-skeleton/spec.md) | In progress |
| 2 | Sign-in and access | AC-01, AC-04, AC-07 to AC-11, AD-01, SV-01 to SV-06 | [002-sign-in-and-access](../specs/002-sign-in-and-access/spec.md) | Done, iPhone check pending |
| 3 | Lists and tasks, working offline | L-01 to L-03, TA-01 to TA-06, UX-02, UX-03, UX-05 to UX-09, NF-04 to NF-07, PWA-02, PWA-03, PWA-07, and TA-08 (Should), which UX-05 needs | [003-lists-and-tasks-offline](../specs/003-lists-and-tasks-offline/spec.md) | Done, iPhone check pending |
| 3b | UX update, closer to Microsoft To Do | UX-14 to UX-19, and the changes of 2026-12-14 to TA-01 (new tasks at the top), TA-04 (no undo), AC-01 and AC-04 (profile picture, ADR-025) | [005-ux-update](../specs/005-ux-update/spec.md) | Done, iPhone check pending. Deployed to the main installation (release muniapp-2026-12-14_1258). Validated on the main installation (2026-12-14): the profile picture, an older session, and the logs (no picture data, SC-009; T056). Validated by the project owner on the main installation and an Android phone, next to Microsoft To Do (2026-12-14): quickstart sections 2 and 4 (T055, T057); SC-002 was judged side by side, as no baseline was taken before the deploy (T001). Not yet checked: the iPhone rows of section 4. |
| 4 | Sharing and real-time updates | SH-01 to SH-07, CO-01 to CO-03, L-04, UX-04, AC-05, AC-12 | [004-sharing-and-real-time](../specs/004-sharing-and-real-time/spec.md) | Done, manual walkthrough pending. Deployed to the main installation (release muniapp-2026-12-14_1517) and checked on an Android phone and an iPhone. |
| 5 | My Day, suggestions and smart lists | MD-01 to MD-07, MD-09, UX-10 (MD-07 and UX-10 moved to Must 2026-12-14; MD-07 without tasks assigned to the user) | [006-my-day](../specs/006-my-day/spec.md) | In progress |
| 6 | Reminders and push notifications | NO-01, NO-02, PWA-06, HO-04 | | Not started |
| 7 | Admin page | AD-02 to AD-05 | | Not started |
| 8 | Install, monitoring and alerts | PWA-01, PWA-05, PWA-10 to PWA-12, NF-02, OB-03, OB-05, OB-07, OB-08 | | Not started |

**Why this order:** each feature builds on the ones before it. Feature 1 is a minimal server that serves an empty web app and `/health`, built as a container and deployed to Azure by the Bicep template and the deploy command, run by the GitHub Actions workflow, with every successful deployment published as a release (ADR-021). From then on, every feature is deployed as it is built, and the steps in [deployment.md](deployment.md) are tested early. Sign-in and the access layer come next, because every request depends on them. Feature 3 lays down the offline sync that sharing, My Day and reminders build on. Feature 3b (added 2026-12-14) reworks the screens of features 2 and 3 to look more like Microsoft To Do before sharing adds more screens, so that feature 4's members and invitation pages are built in the new style from the start. Its spec folder gets the next free number, not 003b. AC-05 (deleting an account) sits in feature 4 because ownership must pass to another member. AC-12 (the allowlist on the admin page, ADR-024) sits in feature 4 next to invitations, so that both ways in are managed in one place; until then, feature 2's allowlist in Key Vault applies. The smart lists Important and Planned (UX-10) were moved into the MVP on 2026-12-14 and sit in feature 5 with My Day, because all three gather tasks across lists. Suggestions in My Day (MD-07) were moved in the same day, after comparing with Microsoft To Do: without an input field on My Day, they are how the day is planned from My Day itself. Logging and OpenTelemetry (OB-01, OB-04) start in feature 1, while the error endpoint, metrics and alerts come in feature 8.

### Requirements that apply to every feature

These are not built once, but checked in every spec and plan: NF-01, NF-03, NF-09, NF-11, NF-13 to NF-18, OS-01, OS-03 and OB-02. Several of them are also principles in the [constitution](../.specify/memory/constitution.md).

## Open questions per feature

Settle these in `/speckit-clarify` for the feature, and update [requirements.md](requirements.md) when an answer changes a requirement.

| Feature | Question |
| --- | --- |
| 1 | Validated in Azure: the main installation and its pipeline (T063) and the logs (T072), the restore (T075), and the custom domain muniapp.no (T053). Still to validate: the cost after a week (T075). Not validated, by the project owner's decision (2026-12-10): SC-001's timing for a new operator, and other operators installing and updating (SC-011, quickstart Q9). |
| 2 | Answered ([research R10](../specs/002-sign-in-and-access/research.md#r10-configuration-secrets-and-the-deploy-command)): How does the deploy command check that the Key Vault secrets exist first? It lists the secrets' names and update times through Azure Resource Manager, never their values. On an existing installation a missing secret stops the deployment with nothing changed; a new installation deploys with sign-in turned off. |
| 2 | Answered ([research R3](../specs/002-sign-in-and-access/research.md#r3-sign-in-in-the-app-installed-on-the-home-screen-of-an-iphone)): Does the installed app on iPhone share the session with Safari? No. Cookies are copied once when the app is added to the home screen (iOS 17.2), and after that they are separate. Sign-in from the installed app may finish in a Safari sheet, so a one-time code carries it back to the app. Still to confirm on a real iPhone, when one is available. |
| 2 | Not yet checked on a real iPhone (quickstart section 4): sign-in in under 1 minute in Safari and in the installed app (SC-001), sign-in from the installed app with or without the code (scenario 1.9), and using the pages with VoiceOver (SC-009). Android was checked on 2026-12-11; the manual TalkBack check was dropped. |
| 3 | Answered (2026-12-11): UX-01 keeps completed tasks as suggestions, but TA-09 removes all completed tasks from a list. Are removed tasks also gone as suggestions? UX-01 was removed from the requirements, so there are no suggestions. |
| 3 | Answered (2026-12-11): UX-09 loads completed tasks in batches, but ADR-011 keeps a full local copy. Are all completed tasks stored on the device, or only some? Only those completed in the last 30 days; older ones are fetched from the server when online ([spec](../specs/003-lists-and-tasks-offline/spec.md) FR-026). |
| 3 | Answered (2026-12-11): How are changes the server rejects shown to the user? Which text length limits apply to list names and task titles? A short message names the list or task, and the server's version is shown. List names have 1–100 characters, task titles 1–255 ([spec](../specs/003-lists-and-tasks-offline/spec.md) FR-006, FR-008, FR-034). |
| 3 | Built, tested by the automated tests, including end-to-end tests in Chromium, and deployed to the main installation (release muniapp-2026-12-11_1416). Validated on the main installation (2026-12-11): the logs in Application Insights hold no list names or task titles (SC-014, T067 step 4). Validated locally (2026-12-14): quickstart section 2 (T066), driven in Chromium by a script, so SC-001's timing for a person was not measured. Validated on the main installation by hand (2026-12-14): the rest of section 3 with a laptop and an Android phone (T067: two devices, airplane mode, and a list deleted while another device is offline). Validated on a real Android phone (2026-12-14): section 4 (T068: the input field above the keyboard, TalkBack, the largest text size, grayscale, and the speed checks SC-004 and SC-005). Not yet checked: the iPhone rows of section 4, which wait until an iPhone is available. |
| 4 | Answered in feature 3 (2026-12-11): Does "the last change wins" (CO-02) apply to the whole task or to each field? To each field, because feature 3 builds the sync ([spec](../specs/003-lists-and-tasks-offline/spec.md) FR-032). |
| 4 | Built, tested by the automated tests, including end-to-end tests in Chromium with two users, and deployed to the main installation (release muniapp-2026-12-14_1517). The main installation never set `ALLOWED-EMAILS`, so nothing moved to the admin page's allowlist. Validated on the main installation (2026-12-14): quickstart section 3 (T082: an address added on the admin page and used to sign in, live updates on two phones on mobile data within 2 seconds, a deployment during use without "Offline", and the logs in Application Insights, which hold no names, email addresses, list names, task titles or tokens). Validated on an Android phone and an iPhone (2026-12-14): section 4 (T083: from an invitation link in a message to the shared list in under 1 minute, and sharing through the system share menu). On the iPhone, one sign-in from a link opened from Messages stopped at Microsoft's own page with "The contextID supplied in the request did not have a matching cookie"; signing in again worked. The TalkBack checks were dropped. Not yet checked: quickstart section 2 by hand with two browsers, and the taps to the share menu (T081, SC-001). |
| 4 | Answered (2026-12-14): ADR-024: when the administrator removes an address from the allowlist, is the address cleared from the row, as personal data no longer needed, or kept with `deleted_at`? Cleared; the row is kept with `deleted_at`, without the address. How do the users, invitations and allowlist fit together on the admin page? In feature 4 the admin page holds the allowlist; feature 7 adds the users and how each got in beside it ([spec](../specs/004-sharing-and-real-time/spec.md) FR-042, Assumptions). |
| 5 | Answered (2026-12-14): MD-05 clears My Day at local midnight. Which time zone applies when the user's devices are in different time zones? Each device's own local date: an entry belongs to the date of the device that added it, and each device shows its own today. The My Day, Important and Planned pages have no input field for new tasks ([spec](../specs/006-my-day/spec.md) FR-018, FR-040). |
| 6 | Reminder is not in the sync rules in section 10. How does a reminder set offline reach the server? |
| 7 | AD-04 (block from the admin page) is Must, but AC-14 (blocking) is Should. Which priority applies? |
| 7 | When a user is blocked, is ownership of their lists transferred, as when an account is deleted? (section 12) |
| 8 | Is data in Litestream backups deleted when an account is deleted (AC-05, GDPR)? (section 12) |
| 8 | Asked 2026-12-14 in feature 5: deleted rows are kept with `deleted_at` without a time limit (ADR-011), so that devices learn of deletions. Should deleted rows older than a limit, for example 90 days (the session length, SV-01), be removed for good, with a full pull for a device whose cursor is older? Needs a new ADR that changes ADR-011. |

## After the MVP

The Should and Could requirements follow the versions in [requirements.md](requirements.md) section 11 (version 1.1 and 2.0). Add them as new rows here when they are planned.
