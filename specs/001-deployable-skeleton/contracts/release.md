# Contract: releases

How a release looks to other operators (FR-007a, FR-007d, ADR-019).

## Version

`muniapp-YYYY-MM-DD_HHmm`, where the date and time are when the release is published, in **UTC**.

Examples: `muniapp-2026-12-09_1432`, `muniapp-2026-12-10_0815`.

- It reads as a date and time, and says at a glance how old a release is.
- All parts have a fixed width, so sorting the names as text gives the order of the releases, and the newer of two releases is the one that sorts last.
- It is valid both as a git tag and as a container image tag.
- UTC avoids gaps and repeats when Norway changes between summer and winter time. A release at 14:32 Norwegian winter time is `_1332`.
- If a release with the same name already exists (two releases in the same minute, which deployment times make unlikely), `-2`, `-3` and so on is added, for example `muniapp-2026-12-09_1432-2`.

## What is published

Only after the `deploy` job succeeded, which means the deploy command exited `0`:

1. **Image tag**: `ghcr.io/pettersh/muniapp:<version>`, pointing to the same image as `:sha-<commit>`. No `latest` tag is published.
2. **Git tag**: `<version>` on the deployed commit.
3. **GitHub release**: named `<version>`, with notes.

Images and tags are never deleted, so operators can stay on an old release.

## Release notes

```markdown
## Before you update

- <every Upgrade-Note trailer since the previous release, with its commit>

## Changes

- <subject of every commit since the previous release>
```

The *Before you update* section is left out when there are no upgrade notes.

## Upgrade-Note trailer

A commit that needs anything beyond running the deploy command again when updating carries a git trailer:

```text
Add Microsoft sign-in

Upgrade-Note: Add the Key Vault secrets MICROSOFT-CLIENT-ID and MICROSOFT-CLIENT-SECRET before updating.
```

AGENTS.md is updated in this feature to require the trailer, so coding agents add it.
