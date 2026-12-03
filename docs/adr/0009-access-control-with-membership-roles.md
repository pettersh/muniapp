# ADR-009: Access control with roles on memberships

- **Status:** Accepted
- **Date:** 2026-11-30

## Context

Lists are shared between users with different permissions. The app can hide buttons, but the server must decide what is allowed.

## Decision

- The Membership table links users to lists with the role owner or editor. Exactly one membership per list has the role owner.
- Only the owner can invite new members, remove members, delete the list and transfer ownership.
- One shared layer on the server checks membership and role for every request and every real-time message.
- The administrator role applies to the whole installation, and gives no access to lists.

## Consequences

- All access logic lives in one place and has automated tests per role.
- A viewer role can be added later with a new value in the role field.

## Alternatives considered

Access rules per table, as in PocketBase, were rejected together with PocketBase (ADR-006).
