# ADR-008: Access to the app via invitation and allowlist

- **Status:** Superseded by ADR-024
- **Date:** 2026-11-30

## Context

Microsoft and Google let anyone with a personal account sign in. The app should only be used by a known circle of people.

## Decision

- A new account is created only when the person arrives through a valid invitation link, or has an email address on the allowlist.
- The administrator and the allowlist are set as environment variables.
- The administrator has a separate admin page with an overview of users and sign-ups, but no access to other people's lists.

## Consequences

- Strangers cannot get in, even if they find the app.
- Invitations also work for Apple users with a hidden email address.
- Changes to the allowlist require a new revision in Container Apps, but no new build of the code.

## Alternatives considered

Approving each new user required more to build. Restrictions at Microsoft and Google do not work for personal accounts, or only temporarily.
