# ADR-007: Sign-in with Microsoft and Google, without our own passwords

- **Status:** Accepted
- **Date:** 2026-11-30

## Context

The users are private individuals. The app must not handle passwords or send email.

## Decision

- Sign-in with a personal Microsoft account is required, Google is wanted, and Apple comes in a later version.
- There are no usernames, passwords or one-time codes of our own, and no guest mode.
- The server handles the whole sign-in with Better Auth, using redirects rather than pop-up windows. The app gets a session cookie (HttpOnly, Secure, SameSite=Lax) that lasts 90 days.

## Consequences

- No access tokens in JavaScript, and therefore less to steal in a possible XSS attack.
- No email sending service is needed.
- Redirects work in an installed PWA on iPhone, but the user must sign in again after installing, because the app has its own storage.
- Endpoints that change data must be protected against CSRF.
- Sign in with Apple requires an Apple Developer account (USD 99 per year) and is therefore postponed.

## Alternatives considered

Email with a one-time code required an email service and was dropped. The built-in authentication in Container Apps was considered, but gives less control. Sign-in in Static Web Apps required a paid plan for custom providers.
