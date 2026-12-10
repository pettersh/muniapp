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
| 2 | Sign-in and access | AC-01, AC-04, AC-07 to AC-12, AD-01, SV-01 to SV-06 | | Not started |
| 3 | Lists and tasks, working offline | L-01 to L-03, TA-01 to TA-06, UX-01 to UX-03, UX-05 to UX-09, NF-04 to NF-07, PWA-02, PWA-03, PWA-07 | | Not started |
| 4 | Sharing and real-time updates | SH-01 to SH-07, CO-01 to CO-03, L-04, UX-04, AC-05 | | Not started |
| 5 | My Day | MD-01 to MD-06, MD-09 | | Not started |
| 6 | Reminders and push notifications | NO-01, NO-02, PWA-06, HO-04 | | Not started |
| 7 | Admin page | AD-02 to AD-05 | | Not started |
| 8 | Install, monitoring and alerts | PWA-01, PWA-05, PWA-10 to PWA-12, NF-02, OB-03, OB-05, OB-07, OB-08 | | Not started |

**Why this order:** each feature builds on the ones before it. Feature 1 is a minimal server that serves an empty web app and `/health`, built as a container and deployed to Azure by the Bicep template and the deploy command, run by the GitHub Actions workflow, with every successful deployment published as a release (ADR-021). From then on, every feature is deployed as it is built, and the steps in [deployment.md](deployment.md) are tested early. Sign-in and the access layer come next, because every request depends on them. Feature 3 lays down the offline sync that sharing, My Day and reminders build on. AC-05 (deleting an account) sits in feature 4 because ownership must pass to another member. Logging and OpenTelemetry (OB-01, OB-04) start in feature 1, while the error endpoint, metrics and alerts come in feature 8.

### Requirements that apply to every feature

These are not built once, but checked in every spec and plan: NF-01, NF-03, NF-09, NF-11, NF-13 to NF-18, OS-01, OS-03 and OB-02. Several of them are also principles in the [constitution](../.specify/memory/constitution.md).

## Open questions per feature

Settle these in `/speckit-clarify` for the feature, and update [requirements.md](requirements.md) when an answer changes a requirement.

| Feature | Question |
| --- | --- |
| 1 | Validated in Azure: the main installation and its pipeline (T063) and the logs (T072), and the restore (T075). Still to validate: the custom domain on the main installation (T053) and the cost (T075). Not validated, by the project owner's decision (2026-12-10): SC-001's timing for a new operator, and other operators installing and updating (SC-011, quickstart Q9). |
| 1 | The cold start misses SC-005: 28.8 s, not under 10 s (quickstart Q7). About 17 s are Container Apps scheduling a replica and pulling the image (the pull itself 5 s), about 4 s the app starting, and about 7.5 s the probes before traffic arrives. A container registry in Azure (research R16) would save at most part of the 5 s pull, so it is not enough. Options: shorter probe periods (no ADR needed, saves a few seconds); always one replica (`minReplicas: 1`), which goes against ADR-002 and costs money while idle; or relaxing SC-005 for the first page after the app has been idle. |
| 2 | Sign-in adds the first Key Vault secrets, and a revision that references a missing secret fails to start. How does the deploy command check that the secrets exist first? (feature 1 research R8) |
| 2 | Signing in again after installing the app on iPhone: does the installed app share the session with Safari? (requirements section 12) |
| 3 | UX-01 keeps completed tasks as suggestions, but TA-09 removes all completed tasks from a list. Are removed tasks also gone as suggestions? |
| 3 | UX-09 loads completed tasks in batches, but ADR-011 keeps a full local copy. Are all completed tasks stored on the device, or only some? |
| 3 | How are changes the server rejects shown to the user? Which text length limits apply to list names and task titles? (section 12) |
| 4 | Does "the last change wins" (CO-02) apply to the whole task or to each field? (section 12) |
| 5 | MD-05 clears My Day at local midnight. Which time zone applies when the user's devices are in different time zones? |
| 6 | Reminder is not in the sync rules in section 10. How does a reminder set offline reach the server? |
| 7 | AD-04 (block from the admin page) is Must, but AC-14 (blocking) is Should. Which priority applies? |
| 7 | When a user is blocked, is ownership of their lists transferred, as when an account is deleted? (section 12) |
| 8 | Is data in Litestream backups deleted when an account is deleted (AC-05, GDPR)? (section 12) |

## After the MVP

The Should and Could requirements follow the versions in [requirements.md](requirements.md) section 11 (version 1.1 and 2.0). Add them as new rows here when they are planned.
